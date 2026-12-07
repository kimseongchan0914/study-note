package com.studynote.common

/** `{ "error": { "code", "message", "fields", "meta" } }` (docs/API.md §1) */
data class ErrorResponse(
    val error: Body,
) {
    data class Body(
        val code: String,
        val message: String,
        val fields: Map<String, String>?,
        val meta: Map<String, Any?>,
    )

    companion object {
        fun of(
            code: ErrorCode,
            message: String = code.defaultMessage,
            fields: Map<String, String>? = null,
            meta: Map<String, Any?> = emptyMap(),
        ) = ErrorResponse(Body(code.name, message, fields, meta))
    }
}
