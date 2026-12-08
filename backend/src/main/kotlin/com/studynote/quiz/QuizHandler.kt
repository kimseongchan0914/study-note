package com.studynote.quiz

import com.studynote.ai.AiCallGate
import com.studynote.ai.AiClient
import com.studynote.ai.AiJob
import com.studynote.ai.AiJobHandler
import com.studynote.ai.AiJobOutcome
import com.studynote.ai.AiJobType
import com.studynote.ai.AiProperties
import com.studynote.ai.AiResult
import com.studynote.ai.FailReason
import com.studynote.ai.GateResult
import com.studynote.ai.LimitReason
import com.studynote.ai.QuizOutput
import com.studynote.ai.Question
import com.studynote.note.NoteService
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component

/**
 * QUIZ 작업 처리기(ARCH §4, F6). 작업의 target_id 가 만들 quiz 행(GENERATING)이다.
 * 1. **실행 시점의** 노트 본문과 해시를 읽는다(그사이 지워졌으면 할 일 없음). 문항 수 = 본문 800자 미만 3, 아니면 5.
 * 2. AI 호출은 모두 `gate.call(모델)`로 한다(호출마다 간격·reserveCall, 429/503/타임아웃 백오프 1회 재시도는 게이트).
 * 3. [QuizValidator]로 검증한다(Iris 설계 §3):
 *    - 형식 실패(응답 해석 불가 포함) → 같은 요청 1회 재시도.
 *    - 근거 실패 → 통과 문항을 keep 으로 넣어 실패 문항 수만큼 1회 재요청. 결과는 keep + 새 문항이고 그 **최종 목록 전체**를
 *      다시 검증해 그 순서 그대로 저장한다(문항 i 의 answerIndex 는 같은 문항 i 의 보기 번호).
 *    - 그래도 실패 → FAILED(AI_INVALID_OUTPUT).
 * 4. 예비 퀴즈 모델(GEMINI_QUIZ_FALLBACK_MODEL)이 있으면, 퀴즈 모델이 구글 429(게이트 재시도 뒤에도 429 → 모델 차단)이거나
 *    이미 막혀 있을 때 그 작업의 남은 호출을 예비 모델로 한다(전환은 한 번).
 * 5. 결과는 그 퀴즈 행에만, 아직 GENERATING 일 때만 쓴다(READY·FAILED·LIMITED). source_hash = 1의 해시 —
 *    실행 중 본문이 바뀌었으면 READY 로 저장되지만 stale 로 보인다(ARCH §4 결과 쓰기 규칙).
 *
 * 한 작업의 최대 호출(=reserveCall) 수: 논리 호출 최대 3번(처음·형식 재시도·근거 재요청) × 게이트 2번(백오프 재시도) = 6,
 * 예비 모델로 바뀌는 논리 호출 하나에서 +2 → 최대 8.
 */
@Component
class QuizHandler(
    private val notes: NoteService,
    private val quizzes: QuizService,
    private val client: AiClient,
    private val props: AiProperties,
) : AiJobHandler {
    private val log = LoggerFactory.getLogger(javaClass)

    override val type = AiJobType.QUIZ

    override fun run(
        job: AiJob,
        gate: AiCallGate,
    ): AiJobOutcome {
        val quizId = job.targetId ?: return AiJobOutcome.Done
        val note = notes.content(job.noteId) ?: return AiJobOutcome.Done
        val result = Generation(gate, note.body).run()

        val (status, reason) =
            when (result) {
                is Result.Ready -> QuizStatus.READY to null
                is Result.Failed ->
                    (if (result.reason == FailReason.AI_LIMIT_REACHED) QuizStatus.LIMITED else QuizStatus.FAILED) to result.reason
            }
        val written = quizzes.writeResult(quizId, status, note.bodyHash, (result as? Result.Ready)?.questions, reason)
        return if (!written || reason == null) AiJobOutcome.Done else AiJobOutcome.Failed(reason)
    }

    override fun onError(job: AiJob) {
        job.targetId?.let(quizzes::failIfStuck)
    }

    private sealed interface Result {
        data class Ready(
            val questions: List<Question>,
        ) : Result

        data class Failed(
            val reason: FailReason,
        ) : Result
    }

    /** 작업 하나의 생성 과정. 예비 모델 전환 상태를 이 안에 둔다. */
    private inner class Generation(
        private val gate: AiCallGate,
        private val body: String,
    ) {
        private val count = QuizService.expectedQuestionCount(body)
        private var model = props.quizModel
        private var switched = false

        fun run(): Result {
            // 처음 생성 + 형식 실패면 같은 요청 1회 재시도
            var validation =
                when (val first = generate(emptyList())) {
                    is Outcome.Error -> return Result.Failed(first.reason)
                    is Outcome.Checked -> first.validation
                }
            if (validation is QuizValidation.FormatInvalid) {
                log.info("quiz format invalid, retrying: {}", validation.reason)
                validation =
                    when (val retry = generate(emptyList())) {
                        is Outcome.Error -> return Result.Failed(retry.reason)
                        is Outcome.Checked -> retry.validation
                    }
            }
            // 근거 실패 문항만 1회 재요청(통과 문항 유지)
            if (validation is QuizValidation.EvidenceInvalid) {
                log.info("quiz evidence invalid, re-requesting {} question(s)", validation.failed.size)
                validation =
                    when (val again = generate(validation.passed)) {
                        is Outcome.Error -> return Result.Failed(again.reason)
                        is Outcome.Checked -> again.validation
                    }
            }
            return when (validation) {
                is QuizValidation.Valid -> Result.Ready(validation.questions)
                is QuizValidation.FormatInvalid -> {
                    log.info("quiz invalid after retry: {}", validation.reason)
                    Result.Failed(FailReason.AI_INVALID_OUTPUT)
                }
                is QuizValidation.EvidenceInvalid -> {
                    log.info("quiz evidence invalid after re-request: {} question(s)", validation.failed.size)
                    Result.Failed(FailReason.AI_INVALID_OUTPUT)
                }
            }
        }

        /** 게이트를 거쳐 한 번(백오프 재시도·예비 모델 포함) 만들고 검증한다. 응답 해석 실패는 형식 실패로 본다. */
        private fun generate(keep: List<Question>): Outcome {
            val result = call(keep)
            if (result is GateResult.Rejected) return Outcome.Error(FailReason.AI_LIMIT_REACHED)
            return when (val r = (result as GateResult.Called).result) {
                is AiResult.Success -> Outcome.Checked(QuizValidator.validate(r.value.questions, body))
                is AiResult.InvalidOutput -> Outcome.Checked(QuizValidation.FormatInvalid("UNPARSEABLE"))
                else -> Outcome.Error(FailReason.of(r)!!)
            }
        }

        private fun call(keep: List<Question>): GateResult<QuizOutput> {
            val result = callWith(model, keep)
            val fallback = props.quizFallback
            if (fallback == null || switched || !providerLimited(result)) return result
            // 퀴즈 모델이 구글 429 로 막힘(게이트가 이미 차단 기록) → 이 작업의 남은 호출은 예비 모델로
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

    private sealed interface Outcome {
        data class Checked(
            val validation: QuizValidation,
        ) : Outcome

        data class Error(
            val reason: FailReason,
        ) : Outcome
    }
}
