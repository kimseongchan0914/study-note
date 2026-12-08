package com.studynote.ai

import com.studynote.note.NoteService
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.scheduling.annotation.EnableScheduling
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.time.Clock
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * ai_job 비동기 워커(ARCH §4). 틱([tick]) 하나에 작업 하나:
 * ① 직전 AI 호출 후 AI_MIN_INTERVAL_MS 가 안 지났으면 작업을 집지 않고 끝(집은 뒤 되돌리지 않음 — QUEUED 유니크 충돌 방지)
 * ② QUEUED 1건을 SELECT … FOR UPDATE SKIP LOCKED 로 집어 RUNNING
 * ③ 노트가 지워졌으면 조용히 DONE
 * ④⑤ 처리기가 [AiCallGate]를 거쳐 reserveCall → 호출 → summary/quiz 갱신
 *
 * 첫 틱 전에 재시작으로 RUNNING 에 남은 작업을 복구한다([recover]).
 */
@Component
class AiJobWorker(
    private val jobs: AiJobRepository,
    private val gate: AiCallGate,
    private val notes: NoteService,
    private val clock: Clock,
    txManager: PlatformTransactionManager,
    handlers: List<AiJobHandler>,
) {
    private val tx = TransactionTemplate(txManager)
    private val log = LoggerFactory.getLogger(javaClass)
    private val handlers: Map<AiJobType, AiJobHandler> = handlers.associateBy { it.type }

    @Volatile
    private var recovered = false

    /**
     * 시작 시 복구(한 트랜잭션). 여러 번 불려도 안전하다.
     * 복구 도중 API 가 같은 노트·종류의 QUEUED 를 막 넣어 부분 유니크에 걸리면 처음부터 다시 한다(그 RUNNING 은 SUPERSEDED 가 됨).
     */
    fun recover() {
        var attempt = 0
        while (true) {
            try {
                val (requeued, superseded) = tx.execute { jobs.recoverRunning(now()) }!!
                if (requeued + superseded > 0) log.info("ai_job recovery: requeued={} superseded={}", requeued, superseded)
                recovered = true
                return
            } catch (e: DataIntegrityViolationException) {
                if (++attempt >= RECOVER_ATTEMPTS) throw e
            }
        }
    }

    /** 작업 하나를 처리했으면 true(노트 삭제로 조용히 끝낸 것 포함). */
    fun tick(): Boolean {
        if (!recovered) recover()
        if (!gate.readyForNext()) return false // ①
        val job = jobs.claimNext(handlers.keys, now()) ?: return false // ②
        if (!notes.exists(job.noteId)) { // ③
            jobs.finish(job.id, AiJobStatus.DONE, NOTE_DELETED, now())
            return true
        }
        val handler = handlers.getValue(job.type)
        val outcome =
            try {
                handler.run(job, gate) // ④⑤
            } catch (e: Exception) {
                // 본문·키는 남기지 않는다(예외 종류만).
                log.error("ai_job {} ({}) failed: {}", job.id, job.type, e.javaClass.name)
                jobs.finish(job.id, AiJobStatus.FAILED, INTERNAL, now())
                runCatching { handler.onError(job) }.onFailure { log.error("ai_job {} onError failed: {}", job.id, it.javaClass.name) }
                return true
            }
        when (outcome) {
            AiJobOutcome.Done -> jobs.finish(job.id, AiJobStatus.DONE, null, now())
            is AiJobOutcome.Failed -> jobs.finish(job.id, AiJobStatus.FAILED, outcome.reason.name, now())
        }
        return true
    }

    private fun now(): Instant = Instant.now(clock).truncatedTo(ChronoUnit.MICROS)

    companion object {
        const val NOTE_DELETED = "NOTE_DELETED"
        const val SUPERSEDED = "SUPERSEDED"
        const val INTERNAL = "INTERNAL"
        private const val RECOVER_ATTEMPTS = 3
    }
}

@Configuration(proxyBeanMethods = false)
class AiConfig {
    /** 호출 간격 대기. 테스트는 시계를 미는 Sleeper 로 바꾼다. */
    @Bean
    fun sleeper(): Sleeper = Sleeper { Thread.sleep(it.toMillis()) }
}

/** 1초마다 워커 틱. `ai.worker.enabled=false`(테스트)면 만들지 않는다. */
@Component
@EnableScheduling
@ConditionalOnProperty(prefix = "ai.worker", name = ["enabled"], havingValue = "true", matchIfMissing = true)
class AiJobScheduler(
    private val worker: AiJobWorker,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Scheduled(fixedDelayString = "\${ai.worker.poll-ms:1000}", initialDelayString = "\${ai.worker.poll-ms:1000}")
    fun poll() {
        try {
            worker.tick()
        } catch (e: Exception) {
            log.error("ai_job worker tick failed: {}", e.javaClass.name)
        }
    }
}
