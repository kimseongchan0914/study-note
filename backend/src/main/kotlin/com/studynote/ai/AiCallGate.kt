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
 * 호출마다(형식 재시도·근거 재요청·백오프 재시도 포함):
 * 1. 직전 호출 후 AI_MIN_INTERVAL_MS 가 안 지났으면 남은 시간만큼 기다림
 * 2. [AiUsageService.reserveCall] — 거절이면 호출하지 않고 [GateResult.Rejected]
 * 3. 호출
 *
 * 429·503·타임아웃 백오프 재시도는 클라이언트가 아니라 여기서 한다(B5 결정: 재시도도 reserveCall 로 1회 센다).
 * 첫 결과가 [AiResult.RateLimited]·[AiResult.Temporary]면 직전 호출이 끝난 뒤 max(간격, [AiProperties.retryBackoffMs])를 기다린 뒤
 * 다시 예약하고 한 번 더 부른다. 재시도 예약이 거절이면 [GateResult.Rejected](LIMITED).
 * 최종 결과가 [AiResult.RateLimited]일 때만 그 모델을 다음 태평양 자정까지 막는다(첫 429 로는 막지 않음).
 *
 * "직전 호출 시각"은 호출이 끝난 시각이다(타임아웃으로 오래 걸린 호출 뒤에도 간격·백오프를 다 기다린다, #31 리뷰).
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

    /** 직전 호출이 끝난 뒤 최소 간격이 지났는가(호출한 적 없으면 true) */
    fun readyForNext(): Boolean = remaining(interval).isZero

    fun <T> call(
        model: String,
        invoke: () -> AiResult<T>,
    ): GateResult<T> {
        val first = attempt(model, interval, invoke)
        val result =
            if (first is GateResult.Called && first.result.retryable) {
                attempt(model, maxOf(interval, Duration.ofMillis(props.retryBackoffMs)), invoke)
            } else {
                first
            }
        if (result is GateResult.Called && result.result is AiResult.RateLimited) usage.blockModel(model)
        return result
    }

    private fun <T> attempt(
        model: String,
        wait: Duration,
        invoke: () -> AiResult<T>,
    ): GateResult<T> {
        remaining(wait).takeUnless { it.isZero }?.let(sleeper::sleep)
        val reservation = usage.reserveCall(model)
        if (reservation is Reservation.Rejected) return GateResult.Rejected(reservation.reason)
        lastCallAt.set(Instant.now(clock))
        try {
            return GateResult.Called(invoke())
        } finally {
            // 간격·백오프는 호출이 **끝난** 시각부터 잰다 — 25초 타임아웃 뒤에도 재시도 전에 백오프만큼 기다린다.
            lastCallAt.set(Instant.now(clock))
        }
    }

    /** 테스트용: 직전 호출 기록을 지운다. */
    fun reset() = lastCallAt.set(null)

    private fun remaining(wait: Duration): Duration {
        val last = lastCallAt.get() ?: return Duration.ZERO
        val left = Duration.between(Instant.now(clock), last.plus(wait))
        return if (left.isNegative) Duration.ZERO else left
    }
}
