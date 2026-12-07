package com.studynote.common

import jakarta.servlet.RequestDispatcher
import jakarta.servlet.http.HttpServletRequest
import org.springframework.boot.web.servlet.error.ErrorController
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

/**
 * 컨트롤러 밖(필터 등)에서 난 오류가 서블릿 /error 로 올 때도 같은 JSON 형식을 준다.
 * Boot 기본 BasicErrorController(예외 메시지·경로를 담는 형식)를 대신한다.
 */
@RestController
class ApiErrorController : ErrorController {
    @RequestMapping("/error")
    fun error(request: HttpServletRequest): ResponseEntity<ErrorResponse> {
        val raw = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE) as? Int ?: 500
        val status = HttpStatus.resolve(raw) ?: HttpStatus.INTERNAL_SERVER_ERROR
        val code =
            when (status) {
                HttpStatus.NOT_FOUND -> ErrorCode.NOT_FOUND
                HttpStatus.UNAUTHORIZED -> ErrorCode.UNAUTHENTICATED
                HttpStatus.FORBIDDEN -> ErrorCode.FORBIDDEN
                else -> if (status.is4xxClientError) ErrorCode.VALIDATION else ErrorCode.INTERNAL
            }
        return ResponseEntity.status(status).body(ErrorResponse.of(code))
    }
}
