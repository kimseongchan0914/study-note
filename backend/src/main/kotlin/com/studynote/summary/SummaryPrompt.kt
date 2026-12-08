package com.studynote.summary

import com.fasterxml.jackson.databind.JsonNode
import com.studynote.ai.SummaryOutput
import org.springframework.core.io.ClassPathResource

/**
 * 요약 프롬프트(`prompts/summary.txt`, 레포가 정본 — ARCH §9-1)·응답 JSON 스키마·응답 해석.
 * 기능별 패키지가 프롬프트·스키마를 갖고 GeminiAiClient 는 전송만 한다(퀴즈는 [com.studynote.quiz.QuizPrompt]).
 */
object SummaryPrompt {
    const val PATH = "prompts/summary.txt"

    /** 시스템 프롬프트(원문 그대로) */
    val system: String by lazy { ClassPathResource(PATH).getContentAsString(Charsets.UTF_8) }

    /** 응답 스키마(JSON Schema). 줄 수(3~5)는 [SummaryHandler]가 다시 검증한다. */
    val schema: Map<String, Any> =
        mapOf(
            "type" to "object",
            "properties" to
                mapOf(
                    "lines" to
                        mapOf(
                            "type" to "array",
                            "items" to mapOf("type" to "string"),
                            "minItems" to 3,
                            "maxItems" to 5,
                        ),
                ),
            "required" to listOf("lines"),
        )

    /** 모델 출력 `{"lines":[…]}` 해석. 모양이 다르면 null(형식 실패). */
    fun parse(json: JsonNode): SummaryOutput? {
        val lines = json.path("lines")
        return if (!lines.isArray || lines.any { !it.isTextual }) null else SummaryOutput(lines.map { it.textValue() })
    }
}
