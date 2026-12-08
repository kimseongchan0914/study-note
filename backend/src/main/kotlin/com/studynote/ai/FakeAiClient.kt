package com.studynote.ai

import com.studynote.common.PlainText
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.stereotype.Component
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger

/**
 * AI_PROVIDER=fake(기본) — 네트워크 없이 고정 규칙으로 답한다(무료 한도를 개발·CI 로 쓰지 않게, ARCH §6).
 * - 요약: 평문으로 바꾼 본문의 앞 문장 3개(모자라면 고정 문장으로 채움)
 * - 퀴즈: [keep] 다음에 본문 문장을 근거(evidence)로 쓰는 고정 문항을 붙여 [count]개
 *
 * 테스트는 [failNext]로 다음 호출들의 실패 모드(429·설정 오류·일시 오류·타임아웃·형식 오류)를 주입한다.
 * 퀴즈 검증(QuizValidator)을 거치게 하려면 응답은 성공이지만 내용이 틀린 모드를 쓴다.
 * - [Mode.QUIZ_BAD_FORMAT]: 문항이 하나 모자란 퀴즈(형식 실패)
 * - [Mode.QUIZ_BAD_EVIDENCE] / [badEvidenceNext]: 근거가 본문에 없는 문항이 섞인 퀴즈(근거 실패)
 * 퀴즈 전용 모드가 [summarize]에 걸리면 평소처럼 성공한다.
 */
@Component
@ConditionalOnProperty(prefix = "ai", name = ["provider"], havingValue = "fake", matchIfMissing = true)
class FakeAiClient : AiClient {
    enum class Mode {
        SUCCESS,
        RATE_LIMITED,
        CONFIG_ERROR,
        TEMPORARY,
        TIMEOUT,
        INVALID_OUTPUT,

        /** 퀴즈: 성공 응답이지만 문항 수가 count - 1(형식 실패) */
        QUIZ_BAD_FORMAT,

        /** 퀴즈: 성공 응답이지만 새로 만든 문항(keep 제외) 전부의 근거가 본문에 없음(근거 실패) */
        QUIZ_BAD_EVIDENCE,
    }

    /** 다음 호출 하나의 계획. [badEvidence]가 있으면 그 번호(0부터)의 문항만 근거를 틀리게 한다. */
    private data class Step(
        val mode: Mode,
        val badEvidence: Set<Int>? = null,
    )

    private val plan = ConcurrentLinkedQueue<Step>()
    private val callCount = AtomicInteger()

    /** TIMEOUT 모드에서 [AiResult.Temporary]를 주기 전에 기다리는 시간 */
    @Volatile
    var timeoutDelayMs: Long = 0

    /** 다음 호출들의 결과를 순서대로 정한다. 다 쓰면 다시 SUCCESS. */
    fun failNext(vararg modes: Mode) {
        plan.addAll(modes.map { Step(it) })
    }

    /** 다음 호출 하나: 퀴즈는 성공하되 문항 번호 [indices](0부터, keep 포함 전체 기준)의 근거만 본문에 없는 문장으로 바꾼다. */
    fun badEvidenceNext(vararg indices: Int) {
        plan.add(Step(Mode.QUIZ_BAD_EVIDENCE, indices.toSet()))
    }

    /** 지금까지 받은 호출 수(summarize + generateQuiz) */
    val calls: Int get() = callCount.get()

    /** generateQuiz 가 받은 모델(호출 순서, null 이면 [DEFAULT_QUIZ_MODEL]) */
    val quizModels = CopyOnWriteArrayList<String>()

    fun reset() {
        quizModels.clear()
        plan.clear()
        callCount.set(0)
        timeoutDelayMs = 0
    }

    override fun summarize(body: String): AiResult<SummaryOutput> =
        respond { _ ->
            val lines = (sentences(body) + FILLER).take(SUMMARY_LINES)
            SummaryOutput(lines)
        }

    override fun generateQuiz(
        body: String,
        count: Int,
        keep: List<Question>,
        model: String?,
    ): AiResult<QuizOutput> {
        quizModels.add(model ?: DEFAULT_QUIZ_MODEL)
        return respond { step ->
            val evidences = sentences(body).filter { it.length >= MIN_EVIDENCE }.ifEmpty { listOf(PlainText.normalize(body)) }
            val made =
                (keep.size until count).map { i ->
                    val evidence = evidences[i % evidences.size]
                    Question(
                        question = "노트 내용과 맞는 것은? (${i + 1})",
                        options = listOf(evidence, "보기 ${i + 1}-2", "보기 ${i + 1}-3", "보기 ${i + 1}-4"),
                        answerIndex = 0,
                        explanation = "노트에 그대로 적혀 있습니다.",
                        evidence = evidence,
                    )
                }
            val questions = keep.take(count) + made
            when (step.mode) {
                Mode.QUIZ_BAD_FORMAT -> QuizOutput(questions.dropLast(1))
                Mode.QUIZ_BAD_EVIDENCE -> {
                    val bad = step.badEvidence ?: (keep.size until count).toSet()
                    QuizOutput(questions.mapIndexed { i, q -> if (i in bad) q.copy(evidence = "$FAKE_EVIDENCE (${i + 1})") else q })
                }
                else -> QuizOutput(questions)
            }
        }
    }

    private fun <T> respond(success: (Step) -> T): AiResult<T> {
        callCount.incrementAndGet()
        val step = plan.poll() ?: Step(Mode.SUCCESS)
        return when (step.mode) {
            Mode.SUCCESS, Mode.QUIZ_BAD_FORMAT, Mode.QUIZ_BAD_EVIDENCE -> AiResult.Success(success(step))
            Mode.RATE_LIMITED -> AiResult.RateLimited
            Mode.CONFIG_ERROR -> AiResult.ConfigError
            Mode.TEMPORARY -> AiResult.Temporary
            Mode.TIMEOUT -> {
                if (timeoutDelayMs > 0) Thread.sleep(timeoutDelayMs)
                AiResult.Temporary
            }
            Mode.INVALID_OUTPUT -> AiResult.InvalidOutput("fake invalid output")
        }
    }

    companion object {
        const val SUMMARY_LINES = 3
        const val MIN_EVIDENCE = 20
        const val DEFAULT_QUIZ_MODEL = "(default)"

        /** 근거 실패 모드에서 쓰는, 노트에 없을 법한 20자 이상 문장 */
        const val FAKE_EVIDENCE = "이 문장은 노트 본문 어디에도 적혀 있지 않은 지어낸 근거입니다."
        private val SENTENCE_END = Regex("""(?<=[.!?。])\s+""")
        private val FILLER = listOf("노트의 핵심 내용을 정리했습니다.", "중요한 개념을 다시 확인하세요.", "예시와 함께 복습해 보세요.")

        /** 평문(PlainText.normalize) 기준 문장들. 근거 검증과 같은 정규화를 써서 evidence 가 본문의 부분 문자열이 된다. */
        fun sentences(body: String): List<String> =
            PlainText.normalize(body).split(SENTENCE_END).map { it.trim() }.filter { it.isNotEmpty() }
    }
}
