package com.studynote.quiz

import com.studynote.ai.AiCallGate
import com.studynote.ai.AiClient
import com.studynote.ai.AiProperties
import com.studynote.ai.AiResult
import com.studynote.ai.FailReason
import com.studynote.ai.GateResult
import com.studynote.ai.LimitReason
import com.studynote.ai.QuizOutput
import com.studynote.ai.Question
import org.slf4j.LoggerFactory

/**
 * 노트 본문 하나로 퀴즈를 만드는 과정(재시도 규칙 포함). [QuizHandler]와 평가셋 실행기(evalQuiz)가 같은 코드를 쓴다.
 * 저장은 하지 않는다 — 결과만 준다.
 *
 * - AI 호출은 모두 `gate.call(모델)`로 한다(호출마다 간격·예약, 429/503/타임아웃 백오프 1회 재시도는 게이트).
 * - [QuizValidator]로 검증한다(Iris 설계 §3):
 *   - 형식 실패(응답 해석 불가 포함) → 같은 요청 1회 재시도.
 *   - 근거 실패 → 통과 문항을 keep 으로 넣어 실패 문항 수만큼 1회 재요청. 결과는 keep + 새 문항이고 그 **최종 목록 전체**를
 *     다시 검증한다(문항 i 의 answerIndex 는 같은 문항 i 의 보기 번호).
 *   - 그래도 실패 → AI_INVALID_OUTPUT.
 * - 예비 퀴즈 모델(GEMINI_QUIZ_FALLBACK_MODEL)이 있으면, 퀴즈 모델이 구글 429(게이트 재시도 뒤에도 429 → 모델 차단)이거나
 *   이미 막혀 있을 때 남은 호출을 예비 모델로 한다(전환은 한 번).
 *
 * 인스턴스 하나는 [run] 한 번용이다(예비 모델 전환 상태를 갖는다).
 */
class QuizGeneration(
    private val client: AiClient,
    private val props: AiProperties,
    private val gate: AiCallGate,
    private val body: String,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    private val count = QuizService.expectedQuestionCount(body)
    private var model = props.quizModel
    private var switched = false
    private val attempts = mutableListOf<Attempt>()

    /** 논리 호출 단계 */
    enum class Stage { INITIAL, FORMAT_RETRY, EVIDENCE_RETRY }

    /**
     * 논리 호출 하나의 결과: 검증 결과 또는 호출 실패 이유(둘 중 하나).
     * [questions]: 검증한 문항 목록(응답 해석 실패·호출 실패면 null). 평가 리포트가 실패 문항까지 보여 줄 때 쓴다.
     */
    data class Attempt(
        val stage: Stage,
        val validation: QuizValidation?,
        val error: FailReason?,
        val questions: List<Question>? = null,
    )

    /**
     * [questions]가 있으면 성공(READY), 없으면 [failReason]으로 실패.
     * [attempts]는 논리 호출 순서대로(게이트의 백오프 재시도는 한 단계 안에 들어간다). [fallbackUsed]: 예비 모델로 바꿨는가.
     */
    data class Result(
        val questions: List<Question>?,
        val failReason: FailReason?,
        val attempts: List<Attempt>,
        val fallbackUsed: Boolean,
    )

    fun run(): Result {
        val final = generateAll()
        return when (final) {
            is QuizValidation.Valid -> result(final.questions, null)
            is QuizValidation.FormatInvalid -> {
                log.info("quiz invalid after retry: {}", final.reason)
                result(null, FailReason.AI_INVALID_OUTPUT)
            }
            is QuizValidation.EvidenceInvalid -> {
                log.info("quiz evidence invalid after re-request: {} question(s)", final.failed.size)
                result(null, FailReason.AI_INVALID_OUTPUT)
            }
            null -> result(null, attempts.last().error)
        }
    }

    private fun result(
        questions: List<Question>?,
        reason: FailReason?,
    ) = Result(questions, reason, attempts.toList(), switched)

    /** 최종 검증 결과. 호출 실패로 끝났으면 null(이유는 마지막 [Attempt.error]). */
    private fun generateAll(): QuizValidation? {
        // 처음 생성 + 형식 실패면 같은 요청 1회 재시도
        var validation = generate(Stage.INITIAL, emptyList()) ?: return null
        if (validation is QuizValidation.FormatInvalid) {
            log.info("quiz format invalid, retrying: {}", validation.reason)
            validation = generate(Stage.FORMAT_RETRY, emptyList()) ?: return null
        }
        // 근거 실패 문항만 1회 재요청(통과 문항 유지)
        if (validation is QuizValidation.EvidenceInvalid) {
            log.info("quiz evidence invalid, re-requesting {} question(s)", validation.failed.size)
            validation = generate(Stage.EVIDENCE_RETRY, validation.passed) ?: return null
        }
        return validation
    }

    /** 게이트를 거쳐 한 번(백오프 재시도·예비 모델 포함) 만들고 검증한다. 응답 해석 실패는 형식 실패로 본다. 호출 실패면 null. */
    private fun generate(
        stage: Stage,
        keep: List<Question>,
    ): QuizValidation? {
        val result = call(keep)
        val attempt =
            if (result is GateResult.Rejected) {
                Attempt(stage, null, FailReason.AI_LIMIT_REACHED)
            } else {
                when (val r = (result as GateResult.Called).result) {
                    is AiResult.Success -> Attempt(stage, QuizValidator.validate(r.value.questions, body), null, r.value.questions)
                    is AiResult.InvalidOutput -> Attempt(stage, QuizValidation.FormatInvalid("UNPARSEABLE"), null)
                    else -> Attempt(stage, null, FailReason.of(r)!!)
                }
            }
        attempts += attempt
        return attempt.validation
    }

    private fun call(keep: List<Question>): GateResult<QuizOutput> {
        val result = callWith(model, keep)
        val fallback = props.quizFallback
        if (fallback == null || switched || !providerLimited(result)) return result
        // 퀴즈 모델이 구글 429 로 막힘(게이트가 이미 차단 기록) → 남은 호출은 예비 모델로
        switched = true
        model = fallback
        log.info("quiz model rate-limited, switching to fallback model")
        return callWith(model, keep)
    }

    private fun callWith(
        m: String,
        keep: List<Question>,
    ): GateResult<QuizOutput> = gate.call(m) { client.generateQuiz(body, count, keep, m) }

    /** 구글 429(재시도 뒤에도) 또는 모델이 이미 막혀 예약 거절 */
    private fun providerLimited(r: GateResult<*>) =
        (r is GateResult.Called && r.result is AiResult.RateLimited) ||
            (r is GateResult.Rejected && r.reason == LimitReason.PROVIDER)
}
