package com.studynote.ai

import com.studynote.ClockSleeper
import com.studynote.IntegrationTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate
import java.sql.Date
import java.time.Duration
import java.time.Instant
import java.time.LocalDate

/**
 * 429·503·타임아웃 백오프 1회 재시도는 게이트가 한다(B5 결정). 재시도도 reserveCall 로 1회 센다 — 실제 ai_usage_day 로 확인.
 */
class AiCallGateTest : IntegrationTest() {
    @Autowired lateinit var jdbc: JdbcTemplate

    @Autowired lateinit var gate: AiCallGate

    @Autowired lateinit var fake: FakeAiClient

    @Autowired lateinit var usage: AiUsageService

    @Autowired lateinit var props: AiProperties

    @Autowired lateinit var sleeper: ClockSleeper

    private val today = LocalDate.parse("2026-12-07")

    @BeforeEach
    fun clean() {
        jdbc.execute("truncate ai_usage_day, ai_model_block")
        clock.setTo(Instant.parse("2026-12-08T03:00:00Z")) // 태평양 2026-12-07
        fake.reset()
        gate.reset()
        sleeper.sleeps.clear()
    }

    private fun calls(): Int = jdbc.queryForList("select calls from ai_usage_day where usage_date = ?", Int::class.java, Date.valueOf(today)).firstOrNull() ?: 0

    private fun blocked(): Boolean = jdbc.queryForObject("select count(*) from ai_model_block", Int::class.java)!! > 0

    private fun summarize() = gate.call(props.summaryModel) { fake.summarize("첫 문장입니다. 둘째 문장입니다.") }

    @Test
    fun `429 → 재시도 1회 → 성공이면 calls 2 증가, 모델은 막지 않는다`() {
        fake.failNext(FakeAiClient.Mode.RATE_LIMITED)
        val r = summarize()
        assertThat(r.failReason).isNull()
        assertThat(fake.calls).isEqualTo(2)
        assertThat(calls()).isEqualTo(2)
        assertThat(blocked()).isFalse()
        // 재시도 전 백오프(직전 호출 기준)
        assertThat(sleeper.sleeps).containsExactly(Duration.ofMillis(props.retryBackoffMs))
    }

    @Test
    fun `429 → 재시도 → 429 면 모델을 다음 태평양 자정까지 막고 LIMITED, calls 2 증가`() {
        fake.failNext(FakeAiClient.Mode.RATE_LIMITED, FakeAiClient.Mode.RATE_LIMITED)
        val r = summarize()
        assertThat(r).isEqualTo(GateResult.Called(AiResult.RateLimited))
        assertThat(r.failReason).isEqualTo(FailReason.AI_LIMIT_REACHED)
        assertThat(fake.calls).isEqualTo(2)
        assertThat(calls()).isEqualTo(2)
        assertThat(usage.usage().summaryBlocked).isTrue()
        assertThat(usage.usage().quizBlocked).isFalse()
    }

    @Test
    fun `503 → 재시도 → 성공, 타임아웃 두 번이면 AI_TEMPORARY`() {
        fake.failNext(FakeAiClient.Mode.TEMPORARY)
        assertThat(summarize().failReason).isNull()
        assertThat(calls()).isEqualTo(2)

        fake.failNext(FakeAiClient.Mode.TIMEOUT, FakeAiClient.Mode.TIMEOUT)
        assertThat(summarize().failReason).isEqualTo(FailReason.AI_TEMPORARY)
        assertThat(calls()).isEqualTo(4)
        assertThat(blocked()).isFalse()
    }

    @Test
    fun `백오프는 호출이 끝난 시각부터 잰다 - 오래 걸린 타임아웃 뒤에도 재시도 전에 백오프를 다 기다린다`() {
        var n = 0
        val r =
            gate.call(props.summaryModel) {
                // 첫 호출은 타임아웃(25초 걸림), 재시도는 바로 성공
                if (n++ == 0) {
                    clock.advance(Duration.ofMillis(props.timeoutMs))
                    AiResult.Temporary
                } else {
                    AiResult.Success(SummaryOutput(listOf("a", "b", "c")))
                }
            }
        assertThat(r.failReason).isNull()
        assertThat(n).isEqualTo(2)
        // 호출 시작 기준이었다면 25초 > 백오프라 기다리지 않았을 것
        assertThat(sleeper.sleeps).containsExactly(Duration.ofMillis(maxOf(props.minIntervalMs, props.retryBackoffMs)))
        // 다음 틱의 간격도 끝난 시각 기준
        assertThat(gate.readyForNext()).isFalse()
        clock.advance(Duration.ofMillis(props.minIntervalMs))
        assertThat(gate.readyForNext()).isTrue()
    }

    @Test
    fun `설정 오류·형식 오류는 재시도하지 않는다`() {
        fake.failNext(FakeAiClient.Mode.CONFIG_ERROR, FakeAiClient.Mode.INVALID_OUTPUT)
        assertThat(summarize().failReason).isEqualTo(FailReason.AI_CONFIG_ERROR)
        assertThat(summarize().failReason).isEqualTo(FailReason.AI_INVALID_OUTPUT)
        assertThat(fake.calls).isEqualTo(2)
        assertThat(calls()).isEqualTo(2)
    }

    @Test
    fun `재시도 직전 하루 상한에 도달하면 다시 부르지 않고 LIMITED`() {
        jdbc.update("insert into ai_usage_day values (?, ?, 0)", Date.valueOf(today), props.dailyLimit - 1)
        fake.failNext(FakeAiClient.Mode.TEMPORARY)
        val r = summarize()
        assertThat(r).isEqualTo(GateResult.Rejected(LimitReason.DAILY))
        assertThat(r.failReason).isEqualTo(FailReason.AI_LIMIT_REACHED)
        assertThat(fake.calls).isEqualTo(1)
        assertThat(calls()).isEqualTo(props.dailyLimit)
        assertThat(blocked()).isFalse()
    }
}
