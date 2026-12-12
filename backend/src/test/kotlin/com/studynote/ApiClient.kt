package com.studynote

import org.assertj.core.api.Assertions.assertThat
import org.springframework.boot.test.web.client.TestRestTemplate
import org.springframework.http.HttpEntity
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity

/**
 * 브라우저처럼 쿠키를 들고 다니는 테스트 클라이언트.
 * GET 외 요청에는 XSRF-TOKEN 쿠키 값을 X-XSRF-TOKEN 헤더로 그대로 붙인다(프론트와 같은 방식, [csrf]=false 면 생략).
 * [forwardedFor]가 있으면 X-Forwarded-For, [cfConnectingIp]가 있으면 CF-Connecting-IP 헤더로 보낸다.
 */
class ApiClient(
    private val rest: TestRestTemplate,
    var forwardedFor: String? = null,
    var cfConnectingIp: String? = null,
) {
    val cookies = linkedMapOf<String, String>()

    /** 마지막 응답의 Set-Cookie 원문(속성 검사용). */
    var lastSetCookies: List<String> = emptyList()
        private set

    fun get(path: String) = exchange(HttpMethod.GET, path)

    fun post(
        path: String,
        body: String? = null,
        csrf: Boolean = true,
    ) = exchange(HttpMethod.POST, path, body, csrf)

    fun exchange(
        method: HttpMethod,
        path: String,
        body: String? = null,
        csrf: Boolean = true,
        headers: HttpHeaders = HttpHeaders(),
    ): ResponseEntity<String> {
        if (cookies.isNotEmpty()) headers.set(HttpHeaders.COOKIE, cookies.entries.joinToString("; ") { "${it.key}=${it.value}" })
        if (csrf && method != HttpMethod.GET) cookies[XSRF]?.let { headers.set("X-XSRF-TOKEN", it) }
        forwardedFor?.let { headers.set("X-Forwarded-For", it) }
        cfConnectingIp?.let { headers.set("CF-Connecting-IP", it) }
        if (body != null && headers.contentType == null) headers.contentType = MediaType.APPLICATION_JSON
        val res = rest.exchange(path, method, HttpEntity(body, headers), String::class.java)
        lastSetCookies = res.headers[HttpHeaders.SET_COOKIE].orEmpty()
        lastSetCookies.forEach(::applySetCookie)
        return res
    }

    /** XSRF 쿠키가 없으면 me 로 먼저 받고 로그인한다. */
    fun login(
        username: String = OWNER_USERNAME,
        password: String = OWNER_PASSWORD,
    ): ResponseEntity<String> {
        if (XSRF !in cookies) get("/api/auth/me")
        return post("/api/auth/login", """{"username":${quote(username)},"password":${quote(password)}}""")
    }

    fun loggedIn(): ApiClient =
        apply {
            val res = login()
            assertThat(res.statusCode).`as`(res.body).isEqualTo(HttpStatus.OK)
        }

    /** 같은 이름의 Set-Cookie 중 마지막 것의 원문. */
    fun setCookie(name: String): String? = lastSetCookies.lastOrNull { it.startsWith("$name=") }

    private fun applySetCookie(header: String) {
        val parts = header.split(';').map { it.trim() }
        val (name, value) = parts.first().split('=', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
        val expired = value.isEmpty() || parts.any { it.equals("Max-Age=0", ignoreCase = true) }
        if (expired) cookies.remove(name) else cookies[name] = value
    }

    private fun quote(s: String) = "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

    companion object {
        const val XSRF = "XSRF-TOKEN"
        const val SESSION = "SESSION"
        const val OWNER_USERNAME = "owner"
        const val OWNER_PASSWORD = "correct-horse-battery-staple-42"
    }
}
