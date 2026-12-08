package com.studynote.quiz

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.studynote.ai.Question
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test

class QuizPromptTest {
    private val mapper = jacksonObjectMapper()

    @Test
    fun `처음 생성 프롬프트 - 문항 수를 넣고 재요청 부분은 없다`() {
        val p = QuizPrompt.initial(5)
        assertThat(p).contains("정확히 5개").contains("그대로 복사").doesNotContain("{{").doesNotContain(QuizPrompt.RETRY_MARKER)
        assertThat(p).doesNotContain("이미 통과한 문항")
    }

    @Test
    fun `재요청 프롬프트 - 통과 문항을 JSON 으로 넣고 새 문항 수만 요청`() {
        val kept = listOf(Question("1차 캐시란?", listOf("a", "b", "c", "d"), 1, "해설", "근거 \"인용\""))
        val p = QuizPrompt.retry(2, kept, mapper)
        assertThat(p).startsWith(QuizPrompt.initial(2)).contains("이미 통과한 문항").contains("새 문항을 정확히 2개만")
        assertThat(p).contains("\"question\" : \"1차 캐시란?\"").contains("\"answerIndex\" : 1").contains("근거 \\\"인용\\\"")
        assertThat(p).doesNotContain("{{").doesNotContain(QuizPrompt.RETRY_MARKER)
    }

    @Test
    fun `스키마 - 문항 수와 보기 4개를 minItems=maxItems 로 고정`() {
        val schema = mapper.valueToTree<com.fasterxml.jackson.databind.JsonNode>(QuizPrompt.schema(3))
        val questions = schema.path("properties").path("questions")
        assertThat(questions.path("minItems").intValue()).isEqualTo(3)
        assertThat(questions.path("maxItems").intValue()).isEqualTo(3)
        val item = questions.path("items")
        val options = item.path("properties").path("options")
        assertThat(options.path("minItems").intValue()).isEqualTo(4)
        assertThat(options.path("maxItems").intValue()).isEqualTo(4)
        val answer = item.path("properties").path("answerIndex")
        assertThat(answer.path("type").textValue()).isEqualTo("integer")
        assertThat(answer.path("minimum").intValue()).isEqualTo(0)
        assertThat(answer.path("maximum").intValue()).isEqualTo(3)
        assertThat(item.path("required").map { it.textValue() })
            .containsExactly("question", "options", "answerIndex", "explanation", "evidence")
        assertThat(schema.path("required").map { it.textValue() }).containsExactly("questions")
        assertThat(QuizPrompt.schema(5).toString()).contains("minItems=5, maxItems=5")
    }
}
