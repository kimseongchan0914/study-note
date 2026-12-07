package com.studynote.note

import com.studynote.common.ApiException
import com.studynote.common.ErrorCode

/** 검증·정리된 노트 입력. 제목은 trim, 태그는 trim 후 대소문자 무시 중복 제거(처음 나온 표기 유지). 본문은 그대로. */
data class NoteInput(
    val title: String,
    val body: String,
    val tags: List<String>,
) {
    companion object {
        const val TITLE_MAX = 200
        const val TAG_MAX = 30
        const val TAGS_MAX = 10

        /**
         * API.md §3 검증. 필드 오류가 있으면 400 VALIDATION(fields), 없고 본문이 길면 400 NOTE_TOO_LONG(meta.length, max).
         * 길이는 모두 Kotlin `String.length`(UTF-16, JS `length` 와 같은 기준).
         */
        fun from(
            req: NoteRequest,
            bodyMax: Int,
        ): NoteInput {
            val fields = linkedMapOf<String, String>()

            val title = req.title?.trim().orEmpty()
            when {
                title.isEmpty() -> fields["title"] = "필수 항목"
                title.length > TITLE_MAX -> fields["title"] = "${TITLE_MAX}자 이하"
            }

            val body = req.body.orEmpty()
            if (body.isBlank()) fields["body"] = "필수 항목"

            val tags = normalizeTags(req.tags.orEmpty(), fields)

            if (fields.isNotEmpty()) throw ApiException(ErrorCode.VALIDATION, fields = fields)
            if (body.length > bodyMax) {
                throw ApiException(ErrorCode.NOTE_TOO_LONG, meta = mapOf("length" to body.length, "max" to bodyMax))
            }
            return NoteInput(title, body, tags)
        }

        private fun normalizeTags(
            raw: List<String?>,
            fields: MutableMap<String, String>,
        ): List<String> {
            val trimmed = raw.map { it?.trim().orEmpty() }
            if (trimmed.any { it.isEmpty() || it.length > TAG_MAX }) {
                fields["tags"] = "각 태그는 1~${TAG_MAX}자"
                return emptyList()
            }
            val unique = trimmed.distinctBy { it.lowercase() }
            if (unique.size > TAGS_MAX) {
                fields["tags"] = "${TAGS_MAX}개 이하"
                return emptyList()
            }
            return unique
        }
    }
}
