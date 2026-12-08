package com.studynote

import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/** 테스트용 시계: 실제 시간 + 조절 가능한 오프셋. [setTo]로 특정 시각에 멈춰 둘 수도 있다(태평양 자정·서머타임 경계). */
class MutableClock(
    private val base: Clock = Clock.systemUTC(),
) : Clock() {
    @Volatile
    private var offset: Duration = Duration.ZERO

    @Volatile
    private var fixed: Instant? = null

    fun advance(duration: Duration) {
        offset = offset.plus(duration)
    }

    /** [instant]에 멈춘다. 이후 [advance]로만 움직인다. */
    fun setTo(instant: Instant) {
        fixed = instant
        offset = Duration.ZERO
    }

    fun reset() {
        offset = Duration.ZERO
        fixed = null
    }

    override fun instant(): Instant = (fixed ?: base.instant()).plus(offset)

    override fun getZone(): ZoneId = ZoneOffset.UTC

    override fun withZone(zone: ZoneId): Clock = throw UnsupportedOperationException()
}
