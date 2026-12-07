package com.studynote.common

import io.mockk.every
import io.mockk.mockk
import jakarta.servlet.http.HttpServletRequest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus
import org.springframework.web.server.ResponseStatusException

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

    @Test
    fun `ResponseStatusException 은 상태를 그대로 두고 reason 은 응답에 넣지 않는다`() {
        val request =
            mockk<HttpServletRequest> {
                every { method } returns "GET"
                every { requestURI } returns "/api/x"
            }

        val notFound = handler.handleStatus(ResponseStatusException(HttpStatus.NOT_FOUND, "secret"), request)
        assertThat(notFound.statusCode).isEqualTo(HttpStatus.NOT_FOUND)
        assertThat(notFound.body!!.error.code).isEqualTo("NOT_FOUND")
        assertThat(notFound.body!!.error.message).doesNotContain("secret")

        val unavailable = handler.handleStatus(ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE), request)
        assertThat(unavailable.statusCode).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE)
        assertThat(unavailable.body!!.error.code).isEqualTo("INTERNAL")
    }

    @Test
    fun `forStatus 는 전용 코드가 있으면 그 코드, 나머지 4xx 는 VALIDATION, 5xx 는 INTERNAL`() {
        assertThat(ErrorCode.forStatus(HttpStatus.METHOD_NOT_ALLOWED)).isEqualTo(ErrorCode.METHOD_NOT_ALLOWED)
        assertThat(ErrorCode.forStatus(HttpStatus.UNSUPPORTED_MEDIA_TYPE)).isEqualTo(ErrorCode.UNSUPPORTED_MEDIA_TYPE)
        assertThat(ErrorCode.forStatus(HttpStatus.UNAUTHORIZED)).isEqualTo(ErrorCode.UNAUTHENTICATED)
        assertThat(ErrorCode.forStatus(HttpStatus.CONFLICT)).isEqualTo(ErrorCode.VALIDATION)
        assertThat(ErrorCode.forStatus(HttpStatus.BAD_GATEWAY)).isEqualTo(ErrorCode.INTERNAL)
    }
}
