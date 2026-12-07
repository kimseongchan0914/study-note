package com.studynote.common

import jakarta.servlet.http.HttpServletRequest
import org.slf4j.LoggerFactory
import org.springframework.http.HttpStatusCode
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.web.ErrorResponseException
import org.springframework.web.ErrorResponse as SpringErrorResponse
import org.springframework.web.HttpMediaTypeNotSupportedException
import org.springframework.web.HttpRequestMethodNotSupportedException
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.MissingServletRequestParameterException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.method.annotation.HandlerMethodValidationException
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException
import org.springframework.web.servlet.NoHandlerFoundException
import org.springframework.web.servlet.resource.NoResourceFoundException

/**
 * 모든 API 오류를 docs/API.md §1 형식으로 만든다(ARCH 7장).
 * 예상 못한 예외는 500 INTERNAL. 로그에는 요청 본문·예외 메시지를 남기지 않는다
 * (예외 메시지에 노트 본문·키가 섞일 수 있음) — 예외 클래스와 스택 위치만.
 */
@RestControllerAdvice
class GlobalExceptionHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    @ExceptionHandler(ApiException::class)
    fun handleApi(e: ApiException): ResponseEntity<ErrorResponse> = respond(e.code, e.message, e.fields, e.meta)

    @ExceptionHandler(MethodArgumentNotValidException::class)
    fun handleInvalidBody(e: MethodArgumentNotValidException): ResponseEntity<ErrorResponse> {
        val fields = linkedMapOf<String, String>()
        e.bindingResult.fieldErrors.forEach { fields.putIfAbsent(it.field, it.defaultMessage ?: "잘못된 값") }
        e.bindingResult.globalErrors.forEach { fields.putIfAbsent(it.objectName, it.defaultMessage ?: "잘못된 값") }
        return respond(ErrorCode.VALIDATION, fields = fields)
    }

    @ExceptionHandler(HandlerMethodValidationException::class)
    fun handleInvalidParams(e: HandlerMethodValidationException): ResponseEntity<ErrorResponse> {
        val fields = linkedMapOf<String, String>()
        e.parameterValidationResults.forEach { result ->
            val name = result.methodParameter.parameterName ?: "param${result.methodParameter.parameterIndex}"
            fields.putIfAbsent(name, result.resolvableErrors.firstOrNull()?.defaultMessage ?: "잘못된 값")
        }
        return respond(ErrorCode.VALIDATION, fields = fields)
    }

    @ExceptionHandler(MissingServletRequestParameterException::class)
    fun handleMissingParam(e: MissingServletRequestParameterException) =
        respond(ErrorCode.VALIDATION, fields = mapOf(e.parameterName to "필수 항목"))

    @ExceptionHandler(MethodArgumentTypeMismatchException::class)
    fun handleTypeMismatch(e: MethodArgumentTypeMismatchException) =
        respond(ErrorCode.VALIDATION, fields = mapOf(e.name to "형식이 올바르지 않음"))

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun handleUnreadable(e: HttpMessageNotReadableException) =
        respond(ErrorCode.VALIDATION, "요청 본문을 읽을 수 없습니다.")

    @ExceptionHandler(NoResourceFoundException::class, NoHandlerFoundException::class)
    fun handleNotFound(e: Exception) = respond(ErrorCode.NOT_FOUND)

    @ExceptionHandler(HttpRequestMethodNotSupportedException::class)
    fun handleMethod(e: HttpRequestMethodNotSupportedException): ResponseEntity<ErrorResponse> {
        val res = respond(ErrorCode.METHOD_NOT_ALLOWED)
        val allowed = e.supportedHttpMethods
        return if (allowed.isNullOrEmpty()) res else ResponseEntity.status(res.statusCode).allow(*allowed.toTypedArray()).body(res.body)
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException::class)
    fun handleMediaType(e: HttpMediaTypeNotSupportedException) = respond(ErrorCode.UNSUPPORTED_MEDIA_TYPE)

    /**
     * 상태를 가진 Spring 예외(ResponseStatusException 포함). 상태는 그대로 두고 code 만 [ErrorCode.forStatus]로 붙인다.
     * reason 문구는 내부 사정이 섞일 수 있어 응답에 쓰지 않는다. 5xx 만 오류 로그.
     */
    @ExceptionHandler(ErrorResponseException::class)
    fun handleStatus(
        e: ErrorResponseException,
        request: HttpServletRequest,
    ): ResponseEntity<ErrorResponse> = respondStatus(e, e.statusCode, request)

    @ExceptionHandler(Exception::class)
    fun handleUnexpected(
        e: Exception,
        request: HttpServletRequest,
    ): ResponseEntity<ErrorResponse> {
        // ErrorResponseException 이 아니면서 상태를 가진 Spring 예외(ServletRequestBindingException 등)도 상태를 지킨다.
        if (e is SpringErrorResponse) return respondStatus(e, e.statusCode, request)
        log.error("Unhandled exception: {} {} -> {}", request.method, request.requestURI, describe(e))
        return respond(ErrorCode.INTERNAL)
    }

    private fun respondStatus(
        e: Exception,
        status: HttpStatusCode,
        request: HttpServletRequest,
    ): ResponseEntity<ErrorResponse> {
        if (status.is5xxServerError) {
            log.error("Server error status {}: {} {} -> {}", status.value(), request.method, request.requestURI, describe(e))
        }
        return ResponseEntity.status(status).body(ErrorResponse.of(ErrorCode.forStatus(status)))
    }

    private fun respond(
        code: ErrorCode,
        message: String = code.defaultMessage,
        fields: Map<String, String>? = null,
        meta: Map<String, Any?> = emptyMap(),
    ): ResponseEntity<ErrorResponse> = ResponseEntity.status(code.status).body(ErrorResponse.of(code, message, fields, meta))

    companion object {
        /** 메시지 없이 예외 클래스 체인과 각 예외의 앱 내 첫 스택 위치만 적는다. */
        fun describe(e: Throwable): String {
            val parts = mutableListOf<String>()
            var current: Throwable? = e
            var depth = 0
            while (current != null && depth < 5) {
                val frame =
                    current.stackTrace.firstOrNull { it.className.startsWith("com.studynote") }
                        ?: current.stackTrace.firstOrNull()
                parts += current.javaClass.name + (frame?.let { " at $it" } ?: "")
                current = current.cause?.takeIf { it !== current }
                depth++
            }
            return parts.joinToString(" <- caused by ")
        }
    }
}
