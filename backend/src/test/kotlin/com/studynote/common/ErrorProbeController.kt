package com.studynote.common

import jakarta.validation.Valid
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Size
import org.springframework.http.HttpStatusCode
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.server.ResponseStatusException

/** 테스트 전용: 오류 형식을 확인하려고 일부러 오류를 내는 엔드포인트. */
@RestController
class ErrorProbeController {
    data class ProbeRequest(
        @field:NotBlank(message = "필수 항목") val title: String?,
        @field:Size(max = 5, message = "5자 이하") val body: String?,
    )

    @PostMapping("/api/_probe/validate")
    fun validate(
        @Valid @RequestBody req: ProbeRequest,
    ) = mapOf("ok" to true)

    @GetMapping("/api/_probe/items/{id}")
    fun item(
        @PathVariable id: Long,
    ): Map<String, Any> = throw ApiException.notFound()

    @GetMapping("/api/_probe/too-long")
    fun tooLong(): Map<String, Any> = throw ApiException(ErrorCode.NOTE_TOO_LONG, meta = mapOf("length" to 20512, "max" to 20000))

    @GetMapping("/api/_probe/status/{status}")
    fun status(
        @PathVariable status: Int,
    ): Map<String, Any> = throw ResponseStatusException(HttpStatusCode.valueOf(status), SECRET)

    @GetMapping("/api/_probe/header")
    fun header(
        @RequestHeader("X-Probe") probe: String,
    ) = mapOf("probe" to probe)

    @GetMapping("/api/_probe/boom")
    fun boom(): Map<String, Any> = throw IllegalStateException(SECRET)

    companion object {
        const val SECRET = "note body secret-key-12345"
    }
}
