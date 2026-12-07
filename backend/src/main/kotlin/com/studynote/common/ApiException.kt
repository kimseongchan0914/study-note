package com.studynote.common

import org.springframework.http.HttpStatus

/**
 * 서비스·컨트롤러에서 던지는 API 오류. [GlobalExceptionHandler]가 공통 오류 형식으로 바꾼다.
 * HTTP 상태는 [code]가 정한다.
 */
class ApiException(
    val code: ErrorCode,
    message: String = code.defaultMessage,
    val fields: Map<String, String>? = null,
    val meta: Map<String, Any?> = emptyMap(),
) : RuntimeException(message) {
    val status: HttpStatus get() = code.status

    override val message: String get() = super.message ?: code.defaultMessage

    companion object {
        fun notFound(message: String = ErrorCode.NOT_FOUND.defaultMessage) = ApiException(ErrorCode.NOT_FOUND, message)
    }
}
