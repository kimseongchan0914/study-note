package com.studynote

import com.studynote.ai.Sleeper
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Primary
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList

/** 통합 테스트에서 앱의 Clock 을 조절 가능한 시계로 바꾼다. AI 호출 간격 대기도 실제로 자지 않고 시계를 민다. */
@TestConfiguration(proxyBeanMethods = false)
class TestClockConfiguration {
    @Bean
    @Primary
    fun mutableClock(): MutableClock = MutableClock()

    @Bean
    @Primary
    fun clockSleeper(clock: MutableClock): ClockSleeper = ClockSleeper(clock)
}

/** 기다린 시간을 기록하고 그만큼 시계를 민다. */
class ClockSleeper(
    private val clock: MutableClock,
) : Sleeper {
    val sleeps = CopyOnWriteArrayList<Duration>()

    override fun sleep(duration: Duration) {
        sleeps.add(duration)
        clock.advance(duration)
    }
}
