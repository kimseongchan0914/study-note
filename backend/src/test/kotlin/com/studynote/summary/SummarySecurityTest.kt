package com.studynote.summary

import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.IntegrationTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.jdbc.core.JdbcTemplate

/** 다시 생성 API 의 인증(세션)·CSRF 를 실제 HTTP 로 확인한다(NoteSecurityTest 와 같은 방식). 만든 노트는 지운다. */
class SummarySecurityTest : IntegrationTest() {
    @Autowired
    lateinit var jdbc: JdbcTemplate

    @Autowired
    lateinit var mapper: ObjectMapper

    private fun assertError(
        res: ResponseEntity<String>,
        status: HttpStatus,
        code: String,
    ) {
        assertThat(res.statusCode).`as`(res.body).isEqualTo(status)
        assertThat(res.body).contains("\"code\":\"$code\"")
    }

    private fun regens(): Int = jdbc.queryForObject("select coalesce(sum(regens), 0) from ai_usage_day", Int::class.java)!!

    @Test
    fun `로그인하지 않으면 401, CSRF 헤더가 없으면 403 - 요약 상태·재생성 횟수 그대로`() {
        val owner = loggedInClient()
        val created = owner.post("/api/notes", """{"title":"보안 테스트","body":"본문"}""")
        assertThat(created.statusCode).isEqualTo(HttpStatus.CREATED)
        val id = mapper.readTree(created.body)["id"].asLong()
        jdbc.update("update summary set status = 'DONE', lines = '[\"a\",\"b\",\"c\"]'::jsonb where note_id = ?", id)
        val before = regens()
        try {
            val anonymous = client()
            anonymous.get("/api/auth/me") // CSRF 쿠키만 받음
            assertError(anonymous.post("/api/notes/$id/summary/regenerate"), HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED")
            assertError(owner.post("/api/notes/$id/summary/regenerate", csrf = false), HttpStatus.FORBIDDEN, "CSRF_INVALID")
            assertThat(jdbc.queryForObject("select status from summary where note_id = ?", String::class.java, id)).isEqualTo("DONE")
            assertThat(regens()).isEqualTo(before)

            val ok = owner.post("/api/notes/$id/summary/regenerate")
            assertThat(ok.statusCode).`as`(ok.body).isEqualTo(HttpStatus.ACCEPTED)
            assertThat(ok.body).isEqualTo("""{"status":"PENDING"}""")
        } finally {
            jdbc.update("delete from note where id = ?", id)
        }
    }
}
