package com.studynote.auth

import com.studynote.MutableClock
import com.studynote.common.ApiException
import com.studynote.common.ErrorCode
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.catchThrowableOfType
import org.junit.jupiter.api.Test
import org.springframework.security.authentication.BadCredentialsException
import java.time.Duration

class LoginAttemptServiceTest {
    private val clock = MutableClock()
    private val service = LoginAttemptService(clock)

    private fun fail(ip: String): ApiException =
        catchThrowableOfType(ApiException::class.java) {
            service.attempt(ip) { throw BadCredentialsException("bad") }
        }

    private fun succeed(ip: String) = service.attempt(ip) { "ok" }

    @Test
    fun `IP 별 연속 4회 실패까지는 401 과 남은 횟수, 5회째에 15분 차단`() {
        for (i in 1..4) {
            val e = fail("1.1.1.1")
            assertThat(e.code).isEqualTo(ErrorCode.INVALID_CREDENTIALS)
            assertThat(e.meta["remainingAttempts"]).isEqualTo(5 - i)
        }
        val blocked = fail("1.1.1.1")
        assertThat(blocked.code).isEqualTo(ErrorCode.TOO_MANY_ATTEMPTS)
        assertThat(blocked.meta["retryAfterSeconds"]).isEqualTo(900L)
    }

    @Test
    fun `차단 중에는 맞는 비밀번호도 인증을 시도하지 않고 429, 15분 뒤 풀린다`() {
        repeat(5) { fail("1.1.1.1") }
        var called = false
        clock.advance(Duration.ofMinutes(10))
        val e = catchThrowableOfType(ApiException::class.java) { service.attempt("1.1.1.1") { called = true } }
        assertThat(e.code).isEqualTo(ErrorCode.TOO_MANY_ATTEMPTS)
        assertThat(e.meta["retryAfterSeconds"]).isEqualTo(300L)
        assertThat(called).isFalse()

        // 다른 IP 는 영향 없음
        assertThat(succeed("2.2.2.2")).isEqualTo("ok")

        clock.advance(Duration.ofMinutes(5))
        assertThat(succeed("1.1.1.1")).isEqualTo("ok")
    }

    @Test
    fun `성공하면 그 IP 의 연속 실패는 0 으로`() {
        repeat(4) { fail("1.1.1.1") }
        succeed("1.1.1.1")
        assertThat(fail("1.1.1.1").meta["remainingAttempts"]).isEqualTo(4)
    }

    @Test
    fun `계정 전체 - IP 를 바꿔도 1시간 안 20회 실패면 15분 잠금`() {
        // IP 당 4회씩(IP 차단 없이) 5개 IP → 20회
        for (n in 1..5) {
            repeat(4) { i ->
                val e = fail("10.0.0.$n")
                if (n == 5 && i == 3) {
                    assertThat(e.code).isEqualTo(ErrorCode.TOO_MANY_ATTEMPTS)
                    assertThat(e.meta["retryAfterSeconds"]).isEqualTo(900L)
                } else {
                    assertThat(e.code).isEqualTo(ErrorCode.INVALID_CREDENTIALS)
                }
            }
        }
        // 처음 보는 IP 도 잠김
        val e = catchThrowableOfType(ApiException::class.java) { succeed("9.9.9.9") }
        assertThat(e.code).isEqualTo(ErrorCode.TOO_MANY_ATTEMPTS)

        clock.advance(Duration.ofMinutes(15))
        assertThat(succeed("9.9.9.9")).isEqualTo("ok")
    }

    @Test
    fun `남은 횟수는 IP 한도와 계정 한도 중 작은 값`() {
        for (n in 1..4) repeat(4) { fail("10.0.0.$n") } // 계정 16회
        assertThat(fail("10.0.0.99").meta["remainingAttempts"]).isEqualTo(3) // IP 4, 계정 3
    }

    @Test
    fun `1시간이 지난 실패는 계정 한도에서 빠진다`() {
        for (n in 1..4) repeat(4) { fail("10.0.0.$n") } // 16회
        clock.advance(Duration.ofMinutes(61))
        for (n in 5..8) repeat(4) { assertThat(fail("10.0.0.$n").code).isEqualTo(ErrorCode.INVALID_CREDENTIALS) }
    }

    @Test
    fun `잠금이 풀린 뒤에도 창 안 실패가 한도 이상이면 다음 실패에서 다시 잠긴다`() {
        for (n in 1..5) repeat(4) { fail("10.0.0.$n") }
        clock.advance(Duration.ofMinutes(16))
        assertThat(fail("10.0.0.50").code).isEqualTo(ErrorCode.TOO_MANY_ATTEMPTS)
    }
}
