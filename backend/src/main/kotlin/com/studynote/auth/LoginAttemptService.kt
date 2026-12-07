package com.studynote.auth

import com.studynote.common.ApiException
import com.studynote.common.ErrorCode
import org.springframework.security.core.AuthenticationException
import org.springframework.stereotype.Service
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * 로그인 시도 제한(ARCH 5장). 두 겹이고 하나라도 걸리면 429 TOO_MANY_ATTEMPTS.
 * - IP별: 연속 실패 [IP_MAX_FAILURES]회 → [BLOCK_DURATION] 차단. 성공하면 그 IP 의 연속 실패는 0.
 * - 계정 전체(IP 무관): 최근 [ACCOUNT_WINDOW] 안의 실패가 [ACCOUNT_MAX_FAILURES]회가 되면 [BLOCK_DURATION] 잠금.
 *   창은 미끄러지므로 잠금이 풀린 뒤에도 창 안 실패가 한도 이상이면 다음 실패에서 바로 다시 잠긴다.
 *
 * 카운터는 메모리에만 있어 서버 재시작 시 초기화된다(설계상 받아들인 위험).
 * 확인→인증→기록을 한 락 안에서 해서, 동시에 여러 요청을 보내 한도를 넘기지 못하게 한다(1인 앱이라 직렬화 비용은 작음).
 */
@Service
class LoginAttemptService(
    private val clock: Clock,
) {
    private class IpState(
        var consecutiveFailures: Int = 0,
        var blockedUntil: Instant? = null,
    )

    private val lock = ReentrantLock()
    private val ipStates = ConcurrentHashMap<String, IpState>()
    private val accountFailures = ArrayDeque<Instant>()
    private var accountLockedUntil: Instant? = null

    /**
     * [ip]가 막혀 있으면 [authenticate]를 부르지 않고 429. 인증 실패([AuthenticationException])면 실패를 기록하고
     * 401 INVALID_CREDENTIALS(meta.remainingAttempts), 이번 실패로 막히면 바로 429.
     */
    fun <T> attempt(
        ip: String,
        authenticate: () -> T,
    ): T =
        lock.withLock {
            val now = clock.instant()
            pruneAccountFailures(now)
            blockedUntil(ip, now)?.let { throw tooManyAttempts(now, it) }

            val result =
                try {
                    authenticate()
                } catch (e: AuthenticationException) {
                    throw recordFailure(ip, now)
                }
            ipStates.remove(ip)
            result
        }

    /** 테스트용: 모든 카운터를 지운다. */
    fun reset() =
        lock.withLock {
            ipStates.clear()
            accountFailures.clear()
            accountLockedUntil = null
        }

    private fun blockedUntil(
        ip: String,
        now: Instant,
    ): Instant? {
        val ipUntil = ipStates[ip]?.blockedUntil?.takeIf { it.isAfter(now) }
        val accountUntil = accountLockedUntil?.takeIf { it.isAfter(now) }
        return listOfNotNull(ipUntil, accountUntil).maxOrNull()
    }

    private fun recordFailure(
        ip: String,
        now: Instant,
    ): ApiException {
        if (ipStates.size >= MAX_TRACKED_IPS) {
            ipStates.entries.removeIf { (_, s) -> s.blockedUntil?.isAfter(now) != true }
        }
        val state = ipStates.getOrPut(ip) { IpState() }
        state.consecutiveFailures++
        if (state.consecutiveFailures >= IP_MAX_FAILURES) {
            state.consecutiveFailures = 0
            state.blockedUntil = now.plus(BLOCK_DURATION)
        }

        accountFailures.addLast(now)
        if (accountFailures.size >= ACCOUNT_MAX_FAILURES) {
            accountLockedUntil = now.plus(BLOCK_DURATION)
        }

        blockedUntil(ip, now)?.let { return tooManyAttempts(now, it) }

        val remaining =
            minOf(
                IP_MAX_FAILURES - state.consecutiveFailures,
                ACCOUNT_MAX_FAILURES - accountFailures.size,
            )
        return ApiException(ErrorCode.INVALID_CREDENTIALS, meta = mapOf("remainingAttempts" to remaining))
    }

    private fun pruneAccountFailures(now: Instant) {
        val windowStart = now.minus(ACCOUNT_WINDOW)
        while (accountFailures.firstOrNull()?.isAfter(windowStart) == false) {
            accountFailures.removeFirst()
        }
    }

    private fun tooManyAttempts(
        now: Instant,
        until: Instant,
    ): ApiException {
        val millis = Duration.between(now, until).toMillis()
        val seconds = maxOf(1L, (millis + 999) / 1000)
        return ApiException(ErrorCode.TOO_MANY_ATTEMPTS, meta = mapOf("retryAfterSeconds" to seconds))
    }

    companion object {
        const val IP_MAX_FAILURES = 5
        const val ACCOUNT_MAX_FAILURES = 20
        val BLOCK_DURATION: Duration = Duration.ofMinutes(15)
        val ACCOUNT_WINDOW: Duration = Duration.ofHours(1)

        /** IP 상태가 이만큼 쌓이면 차단 중이 아닌 항목을 지운다(메모리 상한). */
        private const val MAX_TRACKED_IPS = 10_000
    }
}
