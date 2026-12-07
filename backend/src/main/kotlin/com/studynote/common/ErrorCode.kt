package com.studynote.common

import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode

/**
 * API 오류 코드 고정 목록(docs/API.md §1). 프론트는 [name]으로 문구를 고른다.
 * [defaultMessage]는 개발용 기본 문구.
 */
enum class ErrorCode(
    val status: HttpStatus,
    val defaultMessage: String,
) {
    VALIDATION(HttpStatus.BAD_REQUEST, "입력 값을 확인하세요."),
    NOTE_TOO_LONG(HttpStatus.BAD_REQUEST, "본문이 너무 깁니다."),
    UNAUTHENTICATED(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다."),
    INVALID_CREDENTIALS(HttpStatus.UNAUTHORIZED, "아이디 또는 비밀번호가 틀렸습니다."),
    TOO_MANY_ATTEMPTS(HttpStatus.TOO_MANY_REQUESTS, "로그인 시도가 너무 많습니다."),
    CSRF_INVALID(HttpStatus.FORBIDDEN, "보안 토큰이 없거나 맞지 않습니다."),
    FORBIDDEN(HttpStatus.FORBIDDEN, "접근할 수 없습니다."),
    METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED, "지원하지 않는 메서드입니다."),
    UNSUPPORTED_MEDIA_TYPE(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "지원하지 않는 Content-Type 입니다."),
    NOT_FOUND(HttpStatus.NOT_FOUND, "찾을 수 없습니다."),
    QUIZ_NOT_READY(HttpStatus.CONFLICT, "아직 풀 수 없는 퀴즈입니다."),
    AI_LIMIT_REACHED(HttpStatus.TOO_MANY_REQUESTS, "오늘 AI 사용 한도에 도달했습니다."),
    INTERNAL(HttpStatus.INTERNAL_SERVER_ERROR, "서버 오류가 발생했습니다."),
    ;

    companion object {
        /**
         * 전용 코드 없이 HTTP 상태만 있는 오류(ResponseStatusException, 서블릿 /error 등)에 붙일 코드.
         * 5xx 는 INTERNAL, 목록에 없는 4xx 는 VALIDATION.
         */
        fun forStatus(status: HttpStatusCode): ErrorCode =
            when (status.value()) {
                400 -> VALIDATION
                401 -> UNAUTHENTICATED
                403 -> FORBIDDEN
                404 -> NOT_FOUND
                405 -> METHOD_NOT_ALLOWED
                415 -> UNSUPPORTED_MEDIA_TYPE
                else -> if (status.is4xxClientError) VALIDATION else INTERNAL
            }
    }
}
