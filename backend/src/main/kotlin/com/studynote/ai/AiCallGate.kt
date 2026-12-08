package com.studynote.ai

import org.springframework.stereotype.Component
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.atomic.AtomicReference

/** 기다리기(테스트는 실제로 자지 않고 시계를 민다). */
fun interface Sleeper {
    fun sleep(duration: Duration)
}

/** AI 호출 한 번의 결과: 예약 거절(호출 안 함) 또는 호출 결과. */
sealed interface GateResult<out T> {
    data class Rejected(
        val reason: LimitReason,
    ) : GateResult<Nothing>

    data class Called<T>(
        val result: AiResult<T>,
    ) : GateResult<T>

    /** 실패면 failReason, 성공이면 null. 예약 거절은 AI_LIMIT_REACHED. */
    val failReason: FailReason?
        get() =
            when (this) {
                is Rejected -> FailReason.AI_LIMIT_REACHED
                is Called -> FailReason.of(result)
            }
}

/**
 * 모든 AI 호출이 지나는 문(ARCH §4 ④⑤). 작업 처리기([AiJobHandler])는 [AiClient]를 직접 부르지 않고 [call] 안에서 부른다.
 * 호출마다(형식 재시도·근거 재요청 포함):
 * 1. 직전 호출 후 AI_MIN_INTERVAL_MS 가 안 지났으면 남은 시간만큼 기다림
 * 2. [AiUsageService.reserveCall] — 거절이면 호출하지 않고 [GateResult.Rejected]
 * 3. 호출. 결과가 [AiResult.RateLimited]면 그 모델을 다음 태평양 자정까지 막음
 *
 * 직전 호출 시각은 메모리에 둔다(서버 1대). 워커는 틱마다 [readyForNext]로 간격을 먼저 확인한다(①).
 */
@Component
class AiCallGate(
    private val usage: AiUsageService,
    private val props: AiProperties,
    private val clock: Clock,
    private val sleeper: Sleeper,
) {
    private val lastCallAt = AtomicReference<Instant?>(null)

    private val interval: Duration get() = Duration.ofMillis(props.minIntervalMs)

    /** 직전 호출 후 최소 간격이 지났는가(호출한 적 없으면 true) */
    fun readyForNext(): Boolean = remaining().isZero

    fun <T> call(
        model: String,
        invoke: () -> AiResult<T>,
    ): GateResult<T> {
        remaining().takeUnless { it.isZero }?.let(sleeper::sleep)
        val reservation = usage.reserveCall(model)
        if (reservation is Reservation.Rejected) return GateResult.Rejected(reservation.reason)
        lastCallAt.set(Instant.now(clock))
        val result = invoke()
        if (result is AiResult.RateLimited) usage.blockModel(model)
        return GateResult.Called(result)
    }

    /** 테스트용: 직전 호출 기록을 지운다. */
    fun reset() = lastCallAt.set(null)

    private fun remaining(): Duration {
        val last = lastCallAt.get() ?: return Duration.ZERO
        val left = Duration.between(Instant.now(clock), last.plus(interval))
        return if (left.isNegative) Duration.ZERO else left
    }
}
