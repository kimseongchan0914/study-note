package com.studynote.quiz

import com.studynote.IntegrationTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.jdbc.core.JdbcTemplate

/** 시도 API 에 인증(세션)·CSRF 가 걸려 있는지 실제 HTTP 로 확인한다([NoteSecurityTest]와 같은 방식). 데이터는 만들지 않는다. */
class AttemptSecurityTest : IntegrationTest() {
    @Autowired
    lateinit var jdbc: JdbcTemplate

    private fun assertError(
        res: ResponseEntity<String>,
        status: HttpStatus,
        code: String,
    ) {
        assertThat(res.statusCode).`as`(res.body).isEqualTo(status)
        assertThat(res.body).contains("\"code\":\"$code\"")
    }

    private fun attemptCount() = jdbc.queryForObject("select count(*) from quiz_attempt", Long::class.java)

    @Test
    fun `로그인하지 않으면 시도 제출·조회는 401 UNAUTHENTICATED`() {
        val before = attemptCount()
        val anonymous = client()
        anonymous.get("/api/auth/me") // CSRF 쿠키만 받음
        assertError(anonymous.get("/api/attempts/1"), HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        assertError(anonymous.post("/api/quizzes/1/attempts", """{"answers":[0,0,0]}"""), HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
        assertThat(attemptCount()).isEqualTo(before)
    }

    @Test
    fun `로그인했어도 CSRF 헤더가 없으면 제출은 403 CSRF_INVALID, 있으면 통과(없는 퀴즈라 404)`() {
        val owner = loggedInClient()
        assertError(owner.post("/api/quizzes/999999/attempts", """{"answers":[0]}""", csrf = false), HttpStatus.FORBIDDEN, "CSRF_INVALID")
        assertError(owner.post("/api/quizzes/999999/attempts", """{"answers":[0]}"""), HttpStatus.NOT_FOUND, "NOT_FOUND")
        assertError(owner.get("/api/attempts/999999"), HttpStatus.NOT_FOUND, "NOT_FOUND")
    }
}
