package com.studynote.auth

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.ApiClient
import com.studynote.ApiClient.Companion.SESSION
import com.studynote.ApiClient.Companion.XSRF
import com.studynote.IntegrationTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.jdbc.core.JdbcTemplate
import java.time.Duration
import java.util.Base64

class AuthIntegrationTest : IntegrationTest() {
    @Autowired
    lateinit var mapper: ObjectMapper

    @Autowired
    lateinit var jdbc: JdbcTemplate

    // ---- me · 미인증 ----

    @Test
    fun `로그인 전 me 는 401 이지만 XSRF-TOKEN 쿠키를 httpOnly 없이 내려준다`() {
        val c = client()
        val res = c.get("/api/auth/me")
        assertError(res, HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        val cookie = c.setCookie(XSRF)
        assertThat(cookie).isNotNull()
        assertThat(cookie).doesNotContainIgnoringCase("HttpOnly").containsIgnoringCase("SameSite=Lax").contains("Path=/")
        assertThat(c.cookies[XSRF]).isNotBlank()
    }

    @Test
    fun `로그인 전 보호된 API 는 리다이렉트 없이 401 UNAUTHENTICATED JSON`() {
        val res = client().get("/api/notes")
        assertError(res, HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        assertThat(res.headers.location).isNull()
    }

    @Test
    fun `health 와 SPA 경로는 로그인 없이 열린다`() {
        assertThat(client().get("/actuator/health").statusCode).isEqualTo(HttpStatus.OK)
        assertThat(client().get("/login").statusCode).isEqualTo(HttpStatus.OK)
        assertThat(client().get("/assets/app.js").statusCode).isEqualTo(HttpStatus.OK)
    }

    // ---- 로그인 성공 · 세션 ----

    @Test
    fun `로그인 성공 - 200 과 username, SESSION 쿠키 속성, 이후 me 200`() {
        val c = client()
        c.get("/api/auth/me")
        val tokenBefore = c.cookies[XSRF]

        val res = c.login()
        assertThat(res.statusCode).isEqualTo(HttpStatus.OK)
        assertThat(json(res)["username"].asText()).isEqualTo("owner")

        val session = c.setCookie(SESSION)!!
        assertThat(session).containsIgnoringCase("HttpOnly").containsIgnoringCase("SameSite=Lax")
        assertThat(session).contains("Max-Age=${Duration.ofDays(14).seconds}")
        assertThat(session).doesNotContainIgnoringCase("Secure") // 테스트는 APP_COOKIE_SECURE=false

        // 로그인 응답에서 CSRF 토큰이 교체돼 새 값이 바로 내려온다
        assertThat(c.cookies[XSRF]).isNotBlank().isNotEqualTo(tokenBefore)

        val me = c.get("/api/auth/me")
        assertThat(me.statusCode).isEqualTo(HttpStatus.OK)
        assertThat(json(me)["username"].asText()).isEqualTo("owner")
    }

    @Test
    fun `세션은 Spring Session JDBC 로 DB 에 저장되고 14일 유휴 만료다`() {
        val c = loggedInClient()
        val sessionId = String(Base64.getDecoder().decode(c.cookies[SESSION]))
        val row =
            jdbc.queryForMap(
                "select principal_name, max_inactive_interval from spring_session where session_id = ?",
                sessionId,
            )
        assertThat(row["principal_name"]).isEqualTo("owner")
        assertThat(row["max_inactive_interval"]).isEqualTo(Duration.ofDays(14).seconds.toInt())
    }

    @Test
    fun `로그인하면 세션 ID 가 바뀌고 이전 세션은 쓸 수 없다`() {
        val c = loggedInClient()
        val first = c.cookies[SESSION]!!
        assertThat(c.login().statusCode).isEqualTo(HttpStatus.OK)
        val second = c.cookies[SESSION]!!
        assertThat(second).isNotEqualTo(first)

        val old = client().apply { cookies[SESSION] = first }
        assertThat(old.get("/api/auth/me").statusCode).isEqualTo(HttpStatus.UNAUTHORIZED)
    }

    @Test
    fun `인증된 API 요청마다 SESSION 쿠키 만료를 다시 14일로 민다`() {
        val c = loggedInClient()
        val before = c.cookies[SESSION]
        c.get("/api/auth/me")
        assertThat(c.setCookie(SESSION)).isNotNull()
        assertThat(c.setCookie(SESSION)).contains("Max-Age=${Duration.ofDays(14).seconds}")
        assertThat(c.cookies[SESSION]).isEqualTo(before)
    }

    // ---- 로그아웃 ----

    @Test
    fun `로그아웃 - 204, 세션 행 삭제, 이후 401, 새 XSRF 토큰으로 바로 다시 로그인 가능`() {
        val c = loggedInClient()
        val sessionId = String(Base64.getDecoder().decode(c.cookies[SESSION]))
        val oldSessionCookie = c.cookies[SESSION]!!
        val tokenBefore = c.cookies[XSRF]

        val res = c.post("/api/auth/logout")
        assertThat(res.statusCode).isEqualTo(HttpStatus.NO_CONTENT)
        assertThat(c.cookies).doesNotContainKey(SESSION)
        assertThat(jdbc.queryForObject("select count(*) from spring_session where session_id = ?", Int::class.java, sessionId)).isZero()

        assertError(c.get("/api/auth/me"), HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        val stolen = client().apply { cookies[SESSION] = oldSessionCookie }
        assertThat(stolen.get("/api/notes").statusCode).isEqualTo(HttpStatus.UNAUTHORIZED)

        // 로그아웃 응답이 새 토큰을 줬으므로 me 를 다시 부르지 않아도 로그인 POST 가 통과한다
        val fresh = ApiClient(rest).apply { cookies.putAll(c.cookies) }
        assertThat(fresh.cookies[XSRF]).isNotBlank().isNotEqualTo(tokenBefore)
        assertThat(fresh.post("/api/auth/login", """{"username":"owner","password":"${ApiClient.OWNER_PASSWORD}"}""").statusCode)
            .isEqualTo(HttpStatus.OK)
    }

    // ---- CSRF ----

    @Test
    fun `CSRF 헤더 없는 로그인은 403 CSRF_INVALID`() {
        val c = client()
        c.get("/api/auth/me")
        val res = c.post("/api/auth/login", """{"username":"owner","password":"${ApiClient.OWNER_PASSWORD}"}""", csrf = false)
        assertError(res, HttpStatus.FORBIDDEN, "CSRF_INVALID")
    }

    @Test
    fun `쿠키와 다른 CSRF 헤더는 403 CSRF_INVALID`() {
        val c = client()
        c.get("/api/auth/me")
        val headers = HttpHeaders().apply { set("X-XSRF-TOKEN", "not-the-token") }
        val res =
            c.exchange(
                HttpMethod.POST,
                "/api/auth/login",
                """{"username":"owner","password":"${ApiClient.OWNER_PASSWORD}"}""",
                csrf = false,
                headers = headers,
            )
        assertError(res, HttpStatus.FORBIDDEN, "CSRF_INVALID")
    }

    @Test
    fun `로그인 후에도 CSRF 없는 POST 는 403, 로그아웃도 CSRF 필요`() {
        val c = loggedInClient()
        assertError(c.post("/api/_probe/validate", """{"title":"t","body":"b"}""", csrf = false), HttpStatus.FORBIDDEN, "CSRF_INVALID")
        assertError(c.post("/api/auth/logout", csrf = false), HttpStatus.FORBIDDEN, "CSRF_INVALID")
        assertThat(c.get("/api/auth/me").statusCode).isEqualTo(HttpStatus.OK)
    }

    @Test
    fun `로그인 전 토큰은 로그인 후 쓸 수 없다(토큰 교체)`() {
        val c = client()
        c.get("/api/auth/me")
        val preLogin = c.cookies[XSRF]!!
        c.login()
        val headers = HttpHeaders().apply { set("X-XSRF-TOKEN", preLogin) }
        val res = c.exchange(HttpMethod.POST, "/api/_probe/validate", """{"title":"t","body":"b"}""", csrf = false, headers = headers)
        assertError(res, HttpStatus.FORBIDDEN, "CSRF_INVALID")
    }

    // ---- 실패 · 시도 제한 ----

    @Test
    fun `틀린 비밀번호는 401 INVALID_CREDENTIALS 와 remainingAttempts`() {
        val c = client("198.51.100.1")
        val res = c.login(password = "wrong")
        val err = assertError(res, HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS")
        assertThat(err["meta"]["remainingAttempts"].asInt()).isEqualTo(4)
        assertThat(c.cookies).doesNotContainKey(SESSION)

        val unknownUser = assertError(c.login(username = "nobody"), HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS")
        assertThat(unknownUser["meta"]["remainingAttempts"].asInt()).isEqualTo(3)
    }

    @Test
    fun `빈 값은 400 VALIDATION 이고 시도 횟수에 들어가지 않는다`() {
        val c = client("198.51.100.2")
        c.get("/api/auth/me")
        val err = assertError(c.post("/api/auth/login", """{"username":"","password":""}"""), HttpStatus.BAD_REQUEST, "VALIDATION")
        assertThat(err["fields"]["username"].asText()).isNotBlank()
        assertThat(json(c.login(password = "wrong"))["error"]["meta"]["remainingAttempts"].asInt()).isEqualTo(4)
    }

    @Test
    fun `5회 연속 실패하면 429 TOO_MANY_ATTEMPTS, 맞는 비밀번호도 막히고 15분 뒤 풀린다`() {
        val c = client("198.51.100.3")
        repeat(4) { assertError(c.login(password = "wrong"), HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS") }
        val blocked = assertError(c.login(password = "wrong"), HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS")
        assertThat(blocked["meta"]["retryAfterSeconds"].asLong()).isEqualTo(900)

        clock.advance(Duration.ofMinutes(14))
        val still = assertError(c.login(), HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS")
        assertThat(still["meta"]["retryAfterSeconds"].asLong()).isBetween(1, 60)

        clock.advance(Duration.ofMinutes(1))
        assertThat(c.login().statusCode).isEqualTo(HttpStatus.OK)
    }

    @Test
    fun `X-Forwarded-For 왼쪽 값을 바꿔도 맨 오른쪽 IP 로 막힌다`() {
        for (i in 1..4) {
            val res = client("10.9.9.$i, 203.0.113.50").login(password = "wrong")
            assertError(res, HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS")
        }
        assertError(client("evil, 203.0.113.50").login(password = "wrong"), HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS")
        assertError(client("anything-else, 203.0.113.50").login(), HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS")

        // 프록시가 붙인 값(맨 오른쪽)이 다르면 다른 클라이언트
        val other = client("10.9.9.1, 203.0.113.51").login(password = "wrong")
        assertThat(json(other)["error"]["meta"]["remainingAttempts"].asInt()).isEqualTo(4)
    }

    @Test
    fun `Render 처럼 X-Forwarded-For 맨 오른쪽이 같은 내부 주소여도 CF-Connecting-IP 로 사람을 나눈다`() {
        val attacker = ApiClient(rest, "x, 198.51.100.7, 172.71.0.1, 10.0.0.1", cfConnectingIp = "198.51.100.7")
        repeat(5) { attacker.login(password = "wrong") }
        assertError(attacker.login(), HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS")

        // 같은 내부 주소(맨 오른쪽)로 들어와도 실제 IP 가 다른 오너는 막히지 않는다
        val owner = ApiClient(rest, "203.0.113.77, 172.71.0.2, 10.0.0.1", cfConnectingIp = "203.0.113.77")
        assertThat(owner.login().statusCode).isEqualTo(HttpStatus.OK)
    }

    @Test
    fun `계정 전체 - IP 를 바꿔 가며 20회 실패하면 모든 IP 가 15분 잠긴다`() {
        for (n in 1..5) {
            val c = client("192.0.2.$n")
            repeat(4) { c.login(password = "wrong") }
        }
        val fresh = client("192.0.2.200")
        val err = assertError(fresh.login(), HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS")
        assertThat(err["meta"]["retryAfterSeconds"].asLong()).isEqualTo(900)

        clock.advance(Duration.ofMinutes(15))
        assertThat(fresh.login().statusCode).isEqualTo(HttpStatus.OK)
    }

    // ---- 보안 헤더 ----

    @Test
    fun `CSP 와 기본 보안 헤더`() {
        val res = client().get("/")
        assertThat(res.headers.getFirst("Content-Security-Policy")).isEqualTo(SecurityConfig.CONTENT_SECURITY_POLICY)
        assertThat(res.headers.getFirst("X-Content-Type-Options")).isEqualTo("nosniff")
        assertThat(res.headers.getFirst("X-Frame-Options")).isEqualTo("DENY")
    }

    private fun json(res: ResponseEntity<String>): JsonNode = mapper.readTree(res.body)

    private fun assertError(
        res: ResponseEntity<String>,
        status: HttpStatus,
        code: String,
    ): JsonNode {
        assertThat(res.statusCode).`as`(res.body).isEqualTo(status)
        assertThat(res.headers.contentType?.isCompatibleWith(MediaType.APPLICATION_JSON)).isTrue()
        val err = json(res)["error"]
        assertThat(err["code"].asText()).isEqualTo(code)
        return err
    }
}
