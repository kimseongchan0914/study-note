package com.studynote.note

import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.IntegrationTest
import org.assertj.core.api.Assertions.assertThat
import org.springframework.beans.factory.annotation.Autowired
import org.junit.jupiter.api.Test
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.jdbc.core.JdbcTemplate

/**
 * 노트·태그 API 에 인증(세션)과 CSRF 가 걸려 있는지 실제 HTTP(쿠키 세션, 프론트와 같은 방식)로 확인한다.
 * MockMvc `csrf()` 는 공유 CsrfFilter 의 저장소를 테스트용으로 바꿔 끼우므로, 실제 HTTP 검증은 MockMvc 를 쓰지 않는
 * [IntegrationTest] 컨텍스트에서 한다. 이 컨텍스트의 DB 는 다른 테스트와 같이 쓰므로 만든 노트는 지우고, 태그는 만들지 않는다.
 */
class NoteSecurityTest : IntegrationTest() {
    @Autowired
    lateinit var jdbc: JdbcTemplate

    @Autowired
    lateinit var mapper: ObjectMapper

    private val body = """{"title":"보안 테스트","body":"본문"}"""

    private fun assertError(
        res: ResponseEntity<String>,
        status: HttpStatus,
        code: String,
    ) {
        assertThat(res.statusCode).`as`(res.body).isEqualTo(status)
        assertThat(res.body).contains("\"code\":\"$code\"")
    }

    private fun noteCount() = jdbc.queryForObject("select count(*) from note", Long::class.java)

    @Test
    fun `로그인하지 않으면 노트·태그 API 는 401 UNAUTHENTICATED`() {
        val before = noteCount()
        val anonymous = client()
        anonymous.get("/api/auth/me") // CSRF 쿠키만 받음
        for (path in listOf("/api/notes", "/api/notes/1", "/api/tags")) {
            assertError(anonymous.get(path), HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        }
        // CSRF 토큰이 맞아도 인증이 없으면 401
        assertError(anonymous.post("/api/notes", body), HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        assertError(anonymous.exchange(HttpMethod.DELETE, "/api/notes/1"), HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        assertThat(noteCount()).isEqualTo(before)
    }

    @Test
    fun `로그인했어도 CSRF 헤더가 없으면 POST·PUT·DELETE 는 403 CSRF_INVALID`() {
        val before = noteCount()
        val owner = loggedInClient()
        assertError(owner.post("/api/notes", body, csrf = false), HttpStatus.FORBIDDEN, "CSRF_INVALID")
        assertThat(noteCount()).isEqualTo(before)

        val created = owner.post("/api/notes", body)
        assertThat(created.statusCode).`as`(created.body).isEqualTo(HttpStatus.CREATED)
        val id = mapper.readTree(created.body)["id"].asLong()

        assertError(
            owner.exchange(HttpMethod.PUT, "/api/notes/$id", """{"title":"바뀜","body":"본문"}""", csrf = false),
            HttpStatus.FORBIDDEN,
            "CSRF_INVALID",
        )
        assertError(owner.exchange(HttpMethod.DELETE, "/api/notes/$id", csrf = false), HttpStatus.FORBIDDEN, "CSRF_INVALID")
        assertThat(owner.get("/api/notes/$id").body).contains("\"title\":\"보안 테스트\"")

        assertThat(owner.exchange(HttpMethod.PUT, "/api/notes/$id", """{"title":"바뀜","body":"본문"}""").statusCode)
            .isEqualTo(HttpStatus.OK)
        assertThat(owner.get("/api/tags").statusCode).isEqualTo(HttpStatus.OK)
        assertThat(owner.exchange(HttpMethod.DELETE, "/api/notes/$id").statusCode).isEqualTo(HttpStatus.NO_CONTENT)
        assertThat(noteCount()).isEqualTo(before)
    }
}
