package com.studynote.common

import io.mockk.every
import io.mockk.mockk
import jakarta.servlet.http.HttpServletRequest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus

class GlobalExceptionHandlerTest {
    private val handler = GlobalExceptionHandler()

    @Test
    fun `500 응답 본문에 예외 메시지를 넣지 않는다`() {
        val request =
            mockk<HttpServletRequest> {
                every { method } returns "POST"
                every { requestURI } returns "/api/notes"
            }

        val res = handler.handleUnexpected(RuntimeException("secret body"), request)

        assertThat(res.statusCode).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR)
        assertThat(res.body!!.error.code).isEqualTo("INTERNAL")
        assertThat(res.body!!.error.message).doesNotContain("secret")
    }

    @Test
    fun `describe 는 예외 클래스 체인만 적고 메시지는 적지 않는다`() {
        val e = IllegalStateException("outer secret", IllegalArgumentException("inner secret"))

        val text = GlobalExceptionHandler.describe(e)

        assertThat(text).contains("java.lang.IllegalStateException", "java.lang.IllegalArgumentException")
        assertThat(text).doesNotContain("secret")
    }

    @Test
    fun `ApiException 은 code 의 HTTP 상태와 meta 를 그대로 쓴다`() {
        val res = handler.handleApi(ApiException(ErrorCode.AI_LIMIT_REACHED, meta = mapOf("reason" to "DAILY")))

        assertThat(res.statusCode).isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
        assertThat(res.body!!.error.meta).containsEntry("reason", "DAILY")
        assertThat(res.body!!.error.fields).isNull()
    }
}
