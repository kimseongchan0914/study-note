package com.studynote.ai

import com.studynote.IntegrationTest
import com.studynote.common.ApiException
import com.studynote.common.ErrorCode
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.catchThrowableOfType
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate
import java.sql.Date
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class AiUsageServiceTest : IntegrationTest() {
    @Autowired
    lateinit var usage: AiUsageService

    @Autowired
    lateinit var props: AiProperties

    @Autowired
    lateinit var jdbc: JdbcTemplate

    /** 태평양 2026-12-07 19:00 (PST) */
    private val now = Instant.parse("2026-12-08T03:00:00Z")
    private val today = LocalDate.parse("2026-12-07")
    private val reset = Instant.parse("2026-12-08T08:00:00Z")

    @BeforeEach
    fun clean() {
        jdbc.execute("truncate ai_usage_day, ai_model_block")
        clock.setTo(now)
    }

    private fun setDay(
        calls: Int,
        regens: Int = 0,
        date: LocalDate = today,
    ) = jdbc.update("insert into ai_usage_day(usage_date, calls, regens) values (?, ?, ?)", Date.valueOf(date), calls, regens)

    private fun row(date: LocalDate = today): Pair<Int, Int>? =
        jdbc.query("select calls, regens from ai_usage_day where usage_date = ?", { rs, _ -> rs.getInt(1) to rs.getInt(2) }, Date.valueOf(date)).firstOrNull()

    private fun limitError(block: () -> Unit): ApiException {
        val e = catchThrowableOfType(ApiException::class.java) { block() }
        assertThat(e).isNotNull()
        assertThat(e.code).isEqualTo(ErrorCode.AI_LIMIT_REACHED)
        assertThat(e.meta["resetAt"]).isEqualTo(reset)
        return e
    }

    @Test
    fun `행이 없는 날 첫 예약은 행을 만든다(calls 1, regens 0)`() {
        assertThat(usage.reserveCall(props.summaryModel)).isEqualTo(Reservation.Granted)
        assertThat(row()).isEqualTo(1 to 0)
    }

    @Test
    fun `행이 없는 날 첫 재생성 예약도 행을 만든다(calls 0, regens 1)`() {
        usage.reserveRegen()
        assertThat(row()).isEqualTo(0 to 1)
    }

    @Test
    fun `상한 경계 limit-1 에서 limit 으로 허용, 그다음은 거절하고 세지 않는다`() {
        val limit = props.dailyLimit // 설정값(AI_DAILY_LIMIT, 기본 20)
        setDay(calls = limit - 1)
        usage.checkAvailable(props.summaryModel) // limit-1 → 통과
        assertThat(usage.reserveCall(props.summaryModel)).isEqualTo(Reservation.Granted)
        assertThat(row()!!.first).isEqualTo(limit)

        assertThat(usage.reserveCall(props.summaryModel)).isEqualTo(Reservation.Rejected(LimitReason.DAILY, reset))
        assertThat(row()!!.first).isEqualTo(limit)
        assertThat(limitError { usage.checkAvailable(props.quizModel) }.meta["reason"]).isEqualTo("DAILY")
    }

    @Test
    fun `동시에 예약해도 상한을 넘지 않는다(행 없는 날부터)`() {
        val threads = 80
        val pool = Executors.newFixedThreadPool(16)
        val start = CountDownLatch(1)
        val results =
            (1..threads).map {
                pool.submit<Reservation> {
                    start.await()
                    usage.reserveCall(props.summaryModel)
                }
            }
        start.countDown()
        val granted = results.count { it.get(30, TimeUnit.SECONDS) == Reservation.Granted }
        pool.shutdown()
        assertThat(granted).isEqualTo(props.dailyLimit)
        assertThat(row()!!.first).isEqualTo(props.dailyLimit)
    }

    @Test
    fun `태평양 자정이 지나면 새 날짜 행에 센다`() {
        clock.setTo(reset.minusSeconds(1))
        setDay(calls = props.dailyLimit)
        assertThat(usage.reserveCall(props.summaryModel)).isInstanceOf(Reservation.Rejected::class.java)

        clock.advance(Duration.ofSeconds(1)) // 2026-12-08 00:00 PST
        assertThat(usage.reserveCall(props.summaryModel)).isEqualTo(Reservation.Granted)
        assertThat(row(LocalDate.parse("2026-12-08"))).isEqualTo(1 to 0)
        assertThat(row()).isEqualTo(props.dailyLimit to 0)
        assertThat(usage.usage().resetAt).isEqualTo(Instant.parse("2026-12-09T08:00:00Z"))
    }

    @Test
    fun `서머타임 시작일에는 UTC 07시가 날짜 경계다`() {
        clock.setTo(Instant.parse("2026-03-09T06:59:59Z"))
        usage.reserveCall(props.summaryModel)
        assertThat(usage.usage().resetAt).isEqualTo(Instant.parse("2026-03-09T07:00:00Z"))
        clock.advance(Duration.ofSeconds(1))
        usage.reserveCall(props.summaryModel)
        assertThat(row(LocalDate.parse("2026-03-08"))).isEqualTo(1 to 0)
        assertThat(row(LocalDate.parse("2026-03-09"))).isEqualTo(1 to 0)
    }

    @Test
    fun `재생성은 AI_DAILY_REGEN_LIMIT 까지, 넘으면 REGEN 으로 거절`() {
        val limit = props.dailyRegenLimit // 설정값(AI_DAILY_REGEN_LIMIT, 기본 5)
        repeat(limit) { usage.admit(props.summaryModel, regenerate = true) }
        assertThat(limitError { usage.admit(props.summaryModel, regenerate = true) }.meta["reason"]).isEqualTo("REGEN")
        assertThat(row()).isEqualTo(0 to limit)
        // 처음 생성 요청은 regens 와 상관없다
        usage.admit(props.summaryModel, regenerate = false)
    }

    @Test
    fun `하루 상한에 막힌 동안 재생성 요청은 regens 를 줄이지 않는다`() {
        setDay(calls = props.dailyLimit, regens = 3)
        assertThat(limitError { usage.admit(props.summaryModel, regenerate = true) }.meta["reason"]).isEqualTo("DAILY")
        assertThat(row()).isEqualTo(props.dailyLimit to 3)
    }

    @Test
    fun `모델이 차단된 동안 재생성 요청은 PROVIDER 로 거절되고 regens 를 줄이지 않는다`() {
        usage.blockModel(props.quizModel)
        assertThat(limitError { usage.admit(props.quizModel, regenerate = true) }.meta["reason"]).isEqualTo("PROVIDER")
        assertThat(row()).isNull()
        // 다른 기능(요약 모델)은 막히지 않았다
        usage.admit(props.summaryModel, regenerate = true)
        assertThat(row()).isEqualTo(0 to 1)
    }

    @Test
    fun `차단된 모델은 reserveCall 도 세지 않고 거절, 다음 태평양 자정에 풀린다`() {
        usage.blockModel(props.summaryModel)
        assertThat(jdbc.queryForObject("select blocked_until from ai_model_block where model = ?", java.sql.Timestamp::class.java, props.summaryModel)!!.toInstant())
            .isEqualTo(reset)
        assertThat(usage.reserveCall(props.summaryModel)).isEqualTo(Reservation.Rejected(LimitReason.PROVIDER, reset))
        assertThat(row()).isNull()

        clock.setTo(reset)
        assertThat(usage.reserveCall(props.summaryModel)).isEqualTo(Reservation.Granted)
    }

    @Test
    fun `usage 는 기능별 차단을 따로 주고 blocked 는 둘 다 막혔을 때만 true`() {
        setDay(calls = 12, regens = 2)
        usage.usage().let {
            assertThat(it).isEqualTo(AiUsageView(12, props.dailyLimit, 2, props.dailyRegenLimit, reset, false, false, false, null))
        }

        usage.blockModel(props.quizModel)
        usage.usage().let {
            assertThat(it.summaryBlocked).isFalse()
            assertThat(it.quizBlocked).isTrue()
            assertThat(it.blocked).isFalse()
            assertThat(it.blockedReason).isEqualTo(LimitReason.PROVIDER)
        }

        usage.blockModel(props.summaryModel)
        usage.usage().let {
            assertThat(it.blocked).isTrue()
            assertThat(it.blockedReason).isEqualTo(LimitReason.PROVIDER)
        }

        jdbc.execute("truncate ai_model_block")
        jdbc.update("update ai_usage_day set calls = ?", props.dailyLimit)
        usage.usage().let {
            assertThat(it.summaryBlocked).isTrue()
            assertThat(it.quizBlocked).isTrue()
            assertThat(it.blocked).isTrue()
            assertThat(it.blockedReason).isEqualTo(LimitReason.DAILY)
        }
    }
}
