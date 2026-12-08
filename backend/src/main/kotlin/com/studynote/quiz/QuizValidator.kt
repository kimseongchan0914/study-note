package com.studynote.quiz

import com.fasterxml.jackson.databind.JsonNode
import com.studynote.ai.QuizOutput
import com.studynote.ai.Question
import com.studynote.common.PlainText

/**
 * AI 가 만든 퀴즈를 검증한다(ARCH §4 "퀴즈 검증", AI 설계 §3). 순수 로직 — 저장소·AI 호출 없음.
 *
 * 1. [parse]: 모델 출력 JSON → 문항 목록. 필드가 없거나 타입이 다르면 null(형식 실패). GeminiAiClient 가 쓴다.
 * 2. [validate] 형식: 문항 수 = [QuizService.expectedQuestionCount](본문 800자 미만 3, 아니면 5), 보기 정확히 4개,
 *    보기끼리 정규화 후 중복 없음, `answerIndex` 0~3, 빈 필드(질문·보기·해설·근거) 없음.
 *    형식 실패면 근거는 보지 않는다 → [QuizValidation.FormatInvalid].
 * 3. [validate] 근거: `PlainText.normalize(evidence)`가 [MIN_EVIDENCE]자(UTF-16) 이상이고
 *    `PlainText.normalize(body)`의 부분 문자열이어야 한다. 실패한 문항 번호(0부터)를 [QuizValidation.EvidenceInvalid]로 준다.
 *
 * 처리기(QuizHandler, PR 2)는 FormatInvalid → 같은 요청 1회 재시도, EvidenceInvalid → [QuizValidation.EvidenceInvalid.passed]를
 * keep 으로 넣어 실패 문항 수만큼 1회 재요청, 그래도 실패면 FAILED(AI_INVALID_OUTPUT).
 */
object QuizValidator {
    const val OPTION_COUNT = 4
    const val MIN_EVIDENCE = 20

    private val SPACES = Regex("""(?U)\s+""")

    /** 모델 출력 `{"questions":[{question, options[], answerIndex, explanation, evidence}]}` 해석. 개수·내용 검사는 [validate]. */
    fun parse(json: JsonNode): QuizOutput? {
        val items = json.path("questions")
        if (!items.isArray) return null
        val questions =
            items.map { q ->
                val options = q.path("options")
                val answer = q.path("answerIndex")
                if (!options.isArray || options.any { !it.isTextual } || !answer.isIntegralNumber || !answer.canConvertToInt()) return null
                Question(
                    question = q.path("question").textValue() ?: return null,
                    options = options.map { it.textValue() },
                    answerIndex = answer.intValue(),
                    explanation = q.path("explanation").textValue() ?: return null,
                    evidence = q.path("evidence").textValue() ?: return null,
                )
            }
        return QuizOutput(questions)
    }

    /** 본문 [body](마크다운 원문)에 대해 [questions]를 검증한다. 기대 문항 수는 본문 길이로 정한다. */
    fun validate(
        questions: List<Question>,
        body: String,
    ): QuizValidation {
        formatError(questions, QuizService.expectedQuestionCount(body))?.let { return QuizValidation.FormatInvalid(it) }

        val plainBody = PlainText.normalize(body)
        val failed = questions.indices.filterNot { evidenceOk(questions[it].evidence, plainBody) }
        return if (failed.isEmpty()) {
            QuizValidation.Valid(questions)
        } else {
            QuizValidation.EvidenceInvalid(failed, questions.filterIndexed { i, _ -> i !in failed })
        }
    }

    /** 형식 실패 이유(로그·ai_job 용 짧은 영문, 본문 내용은 넣지 않음). 통과면 null. */
    private fun formatError(
        questions: List<Question>,
        expected: Int,
    ): String? {
        if (questions.size != expected) return "QUESTION_COUNT:${questions.size}/$expected"
        questions.forEachIndexed { i, q ->
            if (q.options.size != OPTION_COUNT) return "OPTION_COUNT:q$i"
            if (q.answerIndex !in 0 until OPTION_COUNT) return "ANSWER_INDEX:q$i"
            if (q.question.isBlank() || q.explanation.isBlank() || q.evidence.isBlank() || q.options.any { it.isBlank() }) {
                return "BLANK_FIELD:q$i"
            }
            if (q.options.map(::optionKey).toSet().size != OPTION_COUNT) return "DUPLICATE_OPTION:q$i"
        }
        return null
    }

    /** 보기 중복 비교용 키: 공백 연속 → 하나, 앞뒤 trim, 소문자(AI 설계 §3 "공백·대소문자 정규화"). */
    internal fun optionKey(option: String): String = SPACES.replace(option, " ").trim().lowercase()

    private fun evidenceOk(
        evidence: String,
        plainBody: String,
    ): Boolean {
        val plain = PlainText.normalize(evidence)
        return plain.length >= MIN_EVIDENCE && plainBody.contains(plain)
    }
}

/** [QuizValidator.validate] 결과 */
sealed interface QuizValidation {
    /** 모든 문항 통과 */
    data class Valid(
        val questions: List<Question>,
    ) : QuizValidation

    /** 형식 실패 → 같은 요청 1회 재시도. [reason]은 로그용 짧은 코드. */
    data class FormatInvalid(
        val reason: String,
    ) : QuizValidation

    /**
     * 형식은 맞지만 근거가 틀린 문항이 있음 → 실패 문항만 1회 재요청.
     * [failed]: 근거 실패 문항 번호(0부터, 오름차순). [passed]: 나머지 문항(원래 순서) — 재요청의 keep 으로 쓴다.
     */
    data class EvidenceInvalid(
        val failed: List<Int>,
        val passed: List<Question>,
    ) : QuizValidation
}
