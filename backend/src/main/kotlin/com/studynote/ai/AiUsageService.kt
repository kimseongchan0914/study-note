package com.studynote.ai

import com.studynote.common.ApiException
import com.studynote.common.ErrorCode
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.sql.Timestamp
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** 상한에 걸린 이유. API.md §1 `AI_LIMIT_REACHED.meta.reason`, §7 `blockedReason` */
enum class LimitReason { DAILY, REGEN, PROVIDER }

/** 예약 결과 */
sealed interface Reservation {
    data object Granted : Reservation

    data class Rejected(
        val reason: LimitReason,
        val resetAt: Instant,
    ) : Reservation
}

/**
 * 하루 AI 사용 상한(ARCH §6, F9). 날짜는 태평양 시간(America/Los_Angeles) 기준, 모든 시각은 주입된 [Clock]에서 구한다.
 *
 * - API 생성 요청: [checkAvailable] → (재생성만) [reserveRegen]. 둘을 순서대로 하는 [admit]을 쓴다.
 * - 워커: AI 호출 직전마다 [reserveCall](보통 [AiCallGate]를 통해).
 * - 예약은 `INSERT … ON CONFLICT DO UPDATE … WHERE … < limit RETURNING` 한 문장이라 행이 없는 날에도, 동시에 불려도 상한을 넘지 않는다.
 */
@Service
class AiUsageService(
    private val jdbc: NamedParameterJdbcTemplate,
    private val props: AiProperties,
    private val clock: Clock,
) : AiCallQuota {
    /** 워커: 호출 1회를 센다. 모델이 막혀 있거나 오늘 calls 가 상한이면 거절(세지 않음). */
    @Transactional
    override fun reserveCall(model: String): Reservation {
        val now = Instant.now(clock)
        if (isBlocked(model, now)) return Reservation.Rejected(LimitReason.PROVIDER, nextReset(now))
        if (props.dailyLimit <= 0) return Reservation.Rejected(LimitReason.DAILY, nextReset(now))
        val granted =
            jdbc
                .queryForList(
                    """
                    insert into ai_usage_day(usage_date, calls, regens) values (:d, 1, 0)
                    on conflict (usage_date) do update set calls = ai_usage_day.calls + 1
                     where ai_usage_day.calls < :limit
                    returning calls
                    """,
                    mapOf("d" to pacificDate(now), "limit" to props.dailyLimit),
                    Int::class.java,
                ).isNotEmpty()
        return if (granted) Reservation.Granted else Reservation.Rejected(LimitReason.DAILY, nextReset(now))
    }

    /** API 생성 요청 사전 확인: 오늘 calls 가 상한이거나 [model]이 막혀 있으면 429 AI_LIMIT_REACHED. 아무것도 세지 않는다. */
    @Transactional(readOnly = true)
    fun checkAvailable(model: String) = checkAvailable(listOf(model))

    /** [models](기본 모델 + 예비 모델) 중 하나라도 막혀 있지 않으면 통과. 전부 막혔으면 PROVIDER. */
    @Transactional(readOnly = true)
    fun checkAvailable(models: List<String>) {
        val now = Instant.now(clock)
        val reason =
            when {
                usedCalls(now) >= props.dailyLimit -> LimitReason.DAILY
                blockedModels(now).containsAll(models) -> LimitReason.PROVIDER
                else -> return
            }
        throw limitReached(reason, nextReset(now))
    }

    /** 재생성 요청 시점에 regens +1. 상한이면 429 AI_LIMIT_REACHED(reason REGEN). */
    @Transactional
    fun reserveRegen() {
        val now = Instant.now(clock)
        if (props.dailyRegenLimit <= 0) throw limitReached(LimitReason.REGEN, nextReset(now))
        val granted =
            jdbc
                .queryForList(
                    """
                    insert into ai_usage_day(usage_date, calls, regens) values (:d, 0, 1)
                    on conflict (usage_date) do update set regens = ai_usage_day.regens + 1
                     where ai_usage_day.regens < :limit
                    returning regens
                    """,
                    mapOf("d" to pacificDate(now), "limit" to props.dailyRegenLimit),
                    Int::class.java,
                ).isNotEmpty()
        if (!granted) throw limitReached(LimitReason.REGEN, nextReset(now))
    }

    /**
     * 생성 요청(API) 시점 순서(ARCH §6): ① [checkAvailable] ② 재생성일 때만 [reserveRegen].
     * ①에서 막히면 regens 는 줄지 않는다. 호출하는 쪽 트랜잭션에 참여하므로 이후 행·작업 생성이 실패하면 regens 도 되돌아간다.
     */
    @Transactional
    fun admit(
        model: String,
        regenerate: Boolean,
    ) = admit(listOf(model), regenerate)

    /** [admit]의 예비 모델 포함판: [models]가 전부 막혔을 때만 PROVIDER 로 거절한다(퀴즈). */
    @Transactional
    fun admit(
        models: List<String>,
        regenerate: Boolean,
    ) {
        checkAvailable(models)
        if (regenerate) reserveRegen()
    }

    /** 제공자 429: [model]을 다음 태평양 자정까지 막는다. */
    @Transactional
    override fun blockModel(model: String) {
        val now = Instant.now(clock)
        jdbc.update(
            """
            insert into ai_model_block(model, blocked_until) values (:m, :until)
            on conflict (model) do update set blocked_until = greatest(ai_model_block.blocked_until, excluded.blocked_until)
            """,
            mapOf("m" to model, "until" to Timestamp.from(nextReset(now))),
        )
    }

    /** API.md §7 GET /api/ai/usage */
    @Transactional(readOnly = true)
    fun usage(): AiUsageView {
        val now = Instant.now(clock)
        val row =
            jdbc
                .query(
                    "select calls, regens from ai_usage_day where usage_date = :d",
                    mapOf("d" to pacificDate(now)),
                ) { rs, _ -> rs.getInt("calls") to rs.getInt("regens") }
                .firstOrNull() ?: (0 to 0)
        val blockedModels = blockedModels(now)
        val daily = row.first >= props.dailyLimit
        val summaryBlocked = daily || props.summaryModel in blockedModels
        // 예비 퀴즈 모델(값이 있을 때만)이 살아 있으면 퀴즈 모델이 막혀도 퀴즈는 막히지 않는다.
        val quizBlocked = daily || blockedModels.containsAll(props.quizModels)
        return AiUsageView(
            used = row.first,
            limit = props.dailyLimit,
            regenUsed = row.second,
            regenLimit = props.dailyRegenLimit,
            resetAt = nextReset(now),
            blocked = summaryBlocked && quizBlocked,
            summaryBlocked = summaryBlocked,
            quizBlocked = quizBlocked,
            blockedReason =
                when {
                    daily -> LimitReason.DAILY
                    summaryBlocked || quizBlocked -> LimitReason.PROVIDER
                    else -> null
                },
        )
    }

    private fun usedCalls(now: Instant): Int =
        jdbc
            .queryForList("select calls from ai_usage_day where usage_date = :d", mapOf("d" to pacificDate(now)), Int::class.java)
            .firstOrNull() ?: 0

    private fun isBlocked(
        model: String,
        now: Instant,
    ): Boolean = model in blockedModels(now)

    private fun blockedModels(now: Instant): Set<String> =
        jdbc
            .queryForList(
                "select model from ai_model_block where blocked_until > :now",
                mapOf("now" to Timestamp.from(now)),
                String::class.java,
            ).toSet()

    companion object {
        val PACIFIC: ZoneId = ZoneId.of("America/Los_Angeles")

        /** [now]의 태평양 시간 날짜(ai_usage_day.usage_date) */
        fun pacificDate(now: Instant): LocalDate = now.atZone(PACIFIC).toLocalDate()

        /** [now] 다음의 태평양 자정(서머타임 반영). API 의 resetAt */
        fun nextReset(now: Instant): Instant = pacificDate(now).plusDays(1).atStartOfDay(PACIFIC).toInstant()

        fun limitReached(
            reason: LimitReason,
            resetAt: Instant,
        ) = ApiException(ErrorCode.AI_LIMIT_REACHED, meta = mapOf("reason" to reason.name, "resetAt" to resetAt))
    }
}

/** API.md §7 (필드 순서·이름 그대로) */
data class AiUsageView(
    val used: Int,
    val limit: Int,
    val regenUsed: Int,
    val regenLimit: Int,
    val resetAt: Instant,
    val blocked: Boolean,
    val summaryBlocked: Boolean,
    val quizBlocked: Boolean,
    val blockedReason: LimitReason?,
)
