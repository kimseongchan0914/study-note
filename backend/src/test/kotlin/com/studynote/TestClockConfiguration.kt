package com.studynote

import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Primary

/** 통합 테스트에서 앱의 Clock 을 조절 가능한 시계로 바꾼다. */
@TestConfiguration(proxyBeanMethods = false)
class TestClockConfiguration {
    @Bean
    @Primary
    fun mutableClock(): MutableClock = MutableClock()
}
