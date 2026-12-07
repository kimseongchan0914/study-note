package com.studynote.common

import com.studynote.IntegrationTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType

class SpaForwardTest : IntegrationTest() {
    @ParameterizedTest
    @ValueSource(strings = ["/", "/login", "/notes/3", "/notes/3/edit", "/notes/3/quiz", "/attempts/5", "/notes/new"])
    fun `api 가 아니고 파일이 아닌 경로는 index html 로 포워드`(path: String) {
        val res = rest.getForEntity(path, String::class.java)
        assertThat(res.statusCode).isEqualTo(HttpStatus.OK)
        assertThat(res.headers.contentType?.isCompatibleWith(MediaType.TEXT_HTML)).isTrue()
        assertThat(res.body).contains("study-note-test-index")
    }

    @ParameterizedTest
    @ValueSource(strings = ["/actuator/env", "/missing.js", "/assets/missing.css"])
    fun `actuator·파일 경로는 포워드하지 않고 404 JSON`(path: String) {
        val res = rest.getForEntity(path, String::class.java)
        assertThat(res.statusCode).isEqualTo(HttpStatus.NOT_FOUND)
        assertThat(res.body).contains("\"code\":\"NOT_FOUND\"").doesNotContain("study-note-test-index")
    }

    @ParameterizedTest
    @ValueSource(strings = ["/api/unknown", "/api/notes/999999", "/api"])
    fun `api 경로는 포워드하지 않는다 - 로그인 전 401, 로그인 후 404 JSON`(path: String) {
        val anonymous = rest.getForEntity(path, String::class.java)
        assertThat(anonymous.statusCode).isEqualTo(HttpStatus.UNAUTHORIZED)
        assertThat(anonymous.body).contains("\"code\":\"UNAUTHENTICATED\"").doesNotContain("study-note-test-index")

        val res = loggedInClient().get(path)
        assertThat(res.statusCode).isEqualTo(HttpStatus.NOT_FOUND)
        assertThat(res.body).contains("\"code\":\"NOT_FOUND\"").doesNotContain("study-note-test-index")
    }

    @ParameterizedTest
    @ValueSource(strings = ["/assets/app.js", "/index.html"])
    fun `실제 정적 파일은 그대로 서빙`(path: String) {
        val res = rest.getForEntity(path, String::class.java)
        assertThat(res.statusCode).isEqualTo(HttpStatus.OK)
    }
}
