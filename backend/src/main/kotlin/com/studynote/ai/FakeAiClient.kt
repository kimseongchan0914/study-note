package com.studynote.ai

import com.studynote.common.PlainText
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.stereotype.Component
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicInteger

/**
 * AI_PROVIDER=fake(기본) — 네트워크 없이 고정 규칙으로 답한다(무료 한도를 개발·CI 로 쓰지 않게, ARCH §6).
 * - 요약: 평문으로 바꾼 본문의 앞 문장 3개(모자라면 고정 문장으로 채움)
 * - 퀴즈: [keep] 다음에 본문 문장을 근거(evidence)로 쓰는 고정 문항을 붙여 [count]개
 *
 * 테스트는 [failNext]로 다음 호출들의 실패 모드(429·설정 오류·일시 오류·타임아웃·형식 오류)를 주입한다.
 */
@Component
@ConditionalOnProperty(prefix = "ai", name = ["provider"], havingValue = "fake", matchIfMissing = true)
class FakeAiClient : AiClient {
    enum class Mode { SUCCESS, RATE_LIMITED, CONFIG_ERROR, TEMPORARY, TIMEOUT, INVALID_OUTPUT }

    private val plan = ConcurrentLinkedQueue<Mode>()
    private val callCount = AtomicInteger()

    /** TIMEOUT 모드에서 [AiResult.Temporary]를 주기 전에 기다리는 시간 */
    @Volatile
    var timeoutDelayMs: Long = 0

    /** 다음 호출들의 결과를 순서대로 정한다. 다 쓰면 다시 SUCCESS. */
    fun failNext(vararg modes: Mode) {
        plan.addAll(modes)
    }

    /** 지금까지 받은 호출 수(summarize + generateQuiz) */
    val calls: Int get() = callCount.get()

    fun reset() {
        plan.clear()
        callCount.set(0)
        timeoutDelayMs = 0
    }

    override fun summarize(body: String): AiResult<SummaryOutput> =
        respond {
            val lines = (sentences(body) + FILLER).take(SUMMARY_LINES)
            SummaryOutput(lines)
        }

    override fun generateQuiz(
        body: String,
        count: Int,
        keep: List<Question>,
    ): AiResult<QuizOutput> =
        respond {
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
            QuizOutput(keep.take(count) + made)
        }

    private fun <T> respond(success: () -> T): AiResult<T> {
        callCount.incrementAndGet()
        return when (plan.poll() ?: Mode.SUCCESS) {
            Mode.SUCCESS -> AiResult.Success(success())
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
        private val SENTENCE_END = Regex("""(?<=[.!?。])\s+""")
        private val FILLER = listOf("노트의 핵심 내용을 정리했습니다.", "중요한 개념을 다시 확인하세요.", "예시와 함께 복습해 보세요.")

        /** 평문(PlainText.normalize) 기준 문장들. 근거 검증과 같은 정규화를 써서 evidence 가 본문의 부분 문자열이 된다. */
        fun sentences(body: String): List<String> =
            PlainText.normalize(body).split(SENTENCE_END).map { it.trim() }.filter { it.isNotEmpty() }
    }
}
