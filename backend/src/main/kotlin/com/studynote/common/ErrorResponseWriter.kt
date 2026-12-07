package com.studynote.common

import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.servlet.http.HttpServletResponse
import org.springframework.http.MediaType
import org.springframework.stereotype.Component

/** 컨트롤러 밖(Security 필터 등)에서 docs/API.md §1 오류 JSON 을 직접 쓴다. */
@Component
class ErrorResponseWriter(
    private val objectMapper: ObjectMapper,
) {
    fun write(
        response: HttpServletResponse,
        code: ErrorCode,
        meta: Map<String, Any?> = emptyMap(),
    ) {
        if (response.isCommitted) return
        response.status = code.status.value()
        response.contentType = MediaType.APPLICATION_JSON_VALUE
        response.characterEncoding = Charsets.UTF_8.name()
        objectMapper.writeValue(response.outputStream, ErrorResponse.of(code, meta = meta))
    }
}
