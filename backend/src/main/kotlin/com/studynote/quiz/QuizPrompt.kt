package com.studynote.quiz

import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.ai.Question
import org.springframework.core.io.ClassPathResource

/**
 * 퀴즈 프롬프트(`prompts/quiz.txt`, 레포가 정본 — ARCH §9-1)와 응답 JSON 스키마.
 *
 * quiz.txt 는 [RETRY_MARKER] 줄로 두 부분으로 나뉜다.
 * - 앞부분: 시스템 프롬프트(처음 생성). `{{count}}` → 만들 문항 수.
 * - 뒷부분: 근거 실패 문항만 다시 만들 때 앞부분 뒤에 덧붙인다. `{{count}}` → 새로 만들 문항 수(실패 문항 수),
 *   `{{kept}}` → 이미 통과한 문항(JSON 배열, 정답·해설·근거 포함). 모델은 새 문항만 [count]개 낸다.
 * 사용자 메시지는 두 경우 모두 노트 본문(마크다운) 그대로다.
 */
object QuizPrompt {
    const val PATH = "prompts/quiz.txt"
    const val RETRY_MARKER = "=== 재요청 ==="

    private val parts: Pair<String, String> by lazy {
        val text = ClassPathResource(PATH).getContentAsString(Charsets.UTF_8)
        val at = text.indexOf(RETRY_MARKER)
        check(at >= 0) { "$PATH 에 $RETRY_MARKER 줄이 없습니다." }
        text.substring(0, at).trim() to text.substring(at + RETRY_MARKER.length).trim()
    }

    /** 처음 생성용 시스템 프롬프트 */
    fun initial(count: Int): String = parts.first.replace("{{count}}", count.toString())

    /** 근거 재요청용 시스템 프롬프트: 통과 문항 [kept]과 겹치지 않는 새 문항 [count]개를 요청 */
    fun retry(
        count: Int,
        kept: List<Question>,
        mapper: ObjectMapper,
    ): String {
        val keptJson = mapper.writerWithDefaultPrettyPrinter().writeValueAsString(kept)
        return initial(count) + "\n\n" + parts.second.replace("{{count}}", count.toString()).replace("{{kept}}", keptJson)
    }

    /**
     * 응답 JSON 스키마(구조화 출력). 요약 스키마와 같은 방식(Map → JSON).
     * 문항 수는 minItems=maxItems=[count], 보기는 minItems=maxItems=4, answerIndex 0~3 으로 고정한다.
     * 모델이 스키마를 어길 수 있고 minLength·uniqueItems 는 무시되므로 [QuizValidator]가 다시 검증한다.
     */
    fun schema(count: Int): Map<String, Any> =
        mapOf(
            "type" to "object",
            "properties" to
                mapOf(
                    "questions" to
                        mapOf(
                            "type" to "array",
                            "minItems" to count,
                            "maxItems" to count,
                            "items" to
                                mapOf(
                                    "type" to "object",
                                    "properties" to
                                        mapOf(
                                            "question" to mapOf("type" to "string"),
                                            "options" to
                                                mapOf(
                                                    "type" to "array",
                                                    "items" to mapOf("type" to "string"),
                                                    "minItems" to QuizValidator.OPTION_COUNT,
                                                    "maxItems" to QuizValidator.OPTION_COUNT,
                                                ),
                                            "answerIndex" to
                                                mapOf(
                                                    "type" to "integer",
                                                    "minimum" to 0,
                                                    "maximum" to QuizValidator.OPTION_COUNT - 1,
                                                ),
                                            "explanation" to mapOf("type" to "string"),
                                            "evidence" to mapOf("type" to "string"),
                                        ),
                                    "required" to listOf("question", "options", "answerIndex", "explanation", "evidence"),
                                ),
                        ),
                ),
            "required" to listOf("questions"),
        )
}
