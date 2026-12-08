package com.studynote.ai

import com.studynote.ClockSleeper
import com.studynote.IntegrationTest
import com.studynote.note.NoteService
import io.mockk.every
import io.mockk.mockk
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.sql.Date
import java.sql.Timestamp
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * AiJobWorker(ARCH §4). 요약·퀴즈 처리기는 B5·B6 몫이라 테스트용 처리기([TestHandler])로 확인한다.
 * 워커는 처리기 목록을 생성자로 받으므로 테스트마다 직접 만든다(나머지는 실제 빈·실제 PostgreSQL).
 */
class AiJobWorkerTest : IntegrationTest() {
    @Autowired lateinit var jdbc: JdbcTemplate

    @Autowired lateinit var jobs: AiJobRepository

    @Autowired lateinit var queue: AiJobQueue

    @Autowired lateinit var gate: AiCallGate

    @Autowired lateinit var usage: AiUsageService

    @Autowired lateinit var props: AiProperties

    @Autowired lateinit var notes: NoteService

    @Autowired lateinit var fake: FakeAiClient

    @Autowired lateinit var sleeper: ClockSleeper

    @Autowired lateinit var txManager: PlatformTransactionManager

    private val now = Instant.parse("2026-12-08T03:00:00Z") // 태평양 2026-12-07
    private val today = LocalDate.parse("2026-12-07")

    @BeforeEach
    fun clean() {
        jdbc.execute("truncate note, tag, ai_usage_day, ai_model_block restart identity cascade")
        clock.setTo(now)
        fake.reset()
        gate.reset()
        sleeper.sleeps.clear()
    }

    /** 테스트용 처리기: [calls]번 AI 를 부르고(게이트 경유), 결과를 기록한다. */
    inner class TestHandler(
        override val type: AiJobType = AiJobType.SUMMARY,
        private val model: String = props.summaryModel,
        private val calls: Int = 1,
        private val beforeCall: (AiJob) -> Unit = {},
    ) : AiJobHandler {
        val seen = mutableListOf<Long>()
        val written = ConcurrentHashMap<Long, String>()
        val errors = mutableListOf<Long>()

        override fun run(
            job: AiJob,
            gate: AiCallGate,
        ): AiJobOutcome {
            seen += job.id
            beforeCall(job)
            repeat(calls) {
                val r = gate.call(model) { fake.summarize("첫 문장입니다. 둘째 문장입니다.") }
                r.failReason?.let { reason ->
                    written[job.noteId] = if (reason == FailReason.AI_LIMIT_REACHED) "LIMITED" else "FAILED"
                    return AiJobOutcome.Failed(reason)
                }
            }
            written[job.noteId] = "DONE"
            return AiJobOutcome.Done
        }

        override fun onError(job: AiJob) {
            errors += job.id
        }
    }

    private fun worker(
        vararg handlers: AiJobHandler,
        noteService: NoteService = notes,
        callGate: AiCallGate = gate,
    ) = AiJobWorker(jobs, callGate, noteService, clock, txManager, handlers.toList())

    private fun note(): Long =
        jdbc.queryForObject(
            "insert into note(title, body, body_hash, preview, created_at, updated_at) values ('t', 'b', repeat('0', 64), 'b', now(), now()) returning id",
            Long::class.java,
        )!!

    private fun job(id: Long): Map<String, Any?> = jdbc.queryForMap("select * from ai_job where id = ?", id)

    private fun status(id: Long) = job(id)["status"]

    private fun calls(): Int = jdbc.queryForList("select calls from ai_usage_day where usage_date = ?", Int::class.java, Date.valueOf(today)).firstOrNull() ?: 0

    private fun insertJob(
        noteId: Long,
        status: String,
        type: AiJobType = AiJobType.SUMMARY,
    ): Long =
        jdbc.queryForObject(
            "insert into ai_job(type, note_id, status, attempts, run_after, created_at, updated_at) values (?, ?, ?, 1, ?, ?, ?) returning id",
            Long::class.java, type.name, noteId, status, Timestamp.from(now), Timestamp.from(now), Timestamp.from(now),
        )!!

    // ------------------------------------------------------------------ 큐

    @Test
    fun `같은 노트·종류의 대기 작업은 하나뿐이고 다시 넣으면 그 작업을 재사용한다`() {
        val n = note()
        val a = queue.enqueue(AiJobType.SUMMARY, n)
        val b = queue.enqueue(AiJobType.SUMMARY, n)
        val q = queue.enqueue(AiJobType.QUIZ, n, targetId = 7)
        assertThat(b).isEqualTo(a)
        assertThat(q).isNotEqualTo(a)
        assertThat(jdbc.queryForObject("select count(*) from ai_job where status = 'QUEUED'", Int::class.java)).isEqualTo(2)
        assertThat(job(q)["target_id"]).isEqualTo(7L)

        // 실행 중(RUNNING)이 되면 새 대기 작업을 넣을 수 있다
        jdbc.update("update ai_job set status = 'RUNNING' where id = ?", a)
        assertThat(queue.enqueue(AiJobType.SUMMARY, n)).isNotEqualTo(a)
    }

    // ------------------------------------------------------------------ 정상 흐름

    @Test
    fun `틱 하나에 작업 하나를 집어 실행하고 DONE 을 남긴다`() {
        val handler = TestHandler()
        val n = note()
        val id = queue.enqueue(AiJobType.SUMMARY, n)
        assertThat(worker(handler).tick()).isTrue()

        val row = job(id)
        assertThat(row["status"]).isEqualTo("DONE")
        assertThat(row["attempts"]).isEqualTo(1)
        assertThat(row["last_error"]).isNull()
        assertThat(handler.written[n]).isEqualTo("DONE")
        assertThat(fake.calls).isEqualTo(1)
        assertThat(calls()).isEqualTo(1)
        // 할 일이 없으면 false
        clock.advance(Duration.ofSeconds(5))
        assertThat(worker(handler).tick()).isFalse()
    }

    @Test
    fun `run_after 가 미래인 작업과 처리기가 없는 종류는 집지 않는다`() {
        val n = note()
        val later = queue.enqueue(AiJobType.SUMMARY, n)
        jdbc.update("update ai_job set run_after = ? where id = ?", Timestamp.from(now.plusSeconds(60)), later)
        val quiz = queue.enqueue(AiJobType.QUIZ, n)
        val w = worker(TestHandler(type = AiJobType.SUMMARY))
        assertThat(w.tick()).isFalse()
        assertThat(status(later)).isEqualTo("QUEUED")
        assertThat(status(quiz)).isEqualTo("QUEUED")
        clock.advance(Duration.ofSeconds(60))
        assertThat(w.tick()).isTrue()
        assertThat(status(later)).isEqualTo("DONE")
        assertThat(status(quiz)).isEqualTo("QUEUED")
    }

    @Test
    fun `처리기가 없는 종류의 작업이 큐 맨 앞에 있어도 뒤의 처리 가능한 작업을 막지 않는다`() {
        val n = note()
        // 가장 오래된(먼저 집힐 순서의) 작업은 처리기가 없는 QUIZ
        val quiz = queue.enqueue(AiJobType.QUIZ, n)
        jdbc.update("update ai_job set run_after = ? where id = ?", Timestamp.from(now.minusSeconds(60)), quiz)
        val summary = queue.enqueue(AiJobType.SUMMARY, note())
        val handler = TestHandler(type = AiJobType.SUMMARY)

        assertThat(worker(handler).tick()).isTrue()
        assertThat(handler.seen).containsExactly(summary)
        assertThat(status(summary)).isEqualTo("DONE")
        // QUIZ 는 집히지도(attempts 0) 실패하지도 않고 대기 그대로
        assertThat(status(quiz)).isEqualTo("QUEUED")
        assertThat(job(quiz)["attempts"]).isEqualTo(0)
        // 집는 쿼리 자체가 처리기 있는 종류로 한정된다
        assertThat(jobs.claimNext(listOf(AiJobType.SUMMARY), now)).isNull()
        assertThat(jobs.claimNext(listOf(AiJobType.QUIZ), now)!!.id).isEqualTo(quiz)
    }

    // ------------------------------------------------------------------ ① 간격

    @Test
    fun `직전 호출 후 4초가 안 지났으면 작업을 집지 않는다`() {
        val handler = TestHandler()
        val w = worker(handler)
        queue.enqueue(AiJobType.SUMMARY, note())
        assertThat(w.tick()).isTrue()

        val second = queue.enqueue(AiJobType.SUMMARY, note())
        clock.advance(Duration.ofMillis(3_999))
        assertThat(w.tick()).isFalse()
        // 집지 않았으므로 QUEUED·attempts 0 그대로
        assertThat(job(second)["status"]).isEqualTo("QUEUED")
        assertThat(job(second)["attempts"]).isEqualTo(0)

        clock.advance(Duration.ofMillis(1))
        assertThat(w.tick()).isTrue()
        assertThat(status(second)).isEqualTo("DONE")
        assertThat(sleeper.sleeps).isEmpty()
    }

    @Test
    fun `한 작업 안의 여러 호출도 4초 간격을 지키고 호출마다 예약한다`() {
        val handler = TestHandler(calls = 3)
        queue.enqueue(AiJobType.SUMMARY, note())
        assertThat(worker(handler).tick()).isTrue()
        assertThat(sleeper.sleeps).containsExactly(Duration.ofMillis(props.minIntervalMs), Duration.ofMillis(props.minIntervalMs))
        assertThat(fake.calls).isEqualTo(3)
        assertThat(calls()).isEqualTo(3)
    }

    // ------------------------------------------------------------------ ② SKIP LOCKED

    @Test
    fun `다른 트랜잭션이 잠근 작업은 건너뛴다(SKIP LOCKED)`() {
        val first = queue.enqueue(AiJobType.SUMMARY, note())
        val second = queue.enqueue(AiJobType.SUMMARY, note())
        val locked = CountDownLatch(1)
        val release = CountDownLatch(1)
        val pool = Executors.newSingleThreadExecutor()
        val holder =
            pool.submit {
                TransactionTemplate(txManager).executeWithoutResult {
                    jdbc.queryForList("select id from ai_job where id = ? for update", first)
                    locked.countDown()
                    release.await(10, TimeUnit.SECONDS)
                }
            }
        locked.await(10, TimeUnit.SECONDS)
        try {
            assertThat(jobs.claimNext(listOf(AiJobType.SUMMARY), now)!!.id).isEqualTo(second)
            // 남은 것은 잠긴 작업뿐 → 기다리지 않고 null
            assertThat(jobs.claimNext(listOf(AiJobType.SUMMARY), now)).isNull()
        } finally {
            release.countDown()
            holder.get(10, TimeUnit.SECONDS)
            pool.shutdown()
        }
        assertThat(jobs.claimNext(listOf(AiJobType.SUMMARY), now)!!.id).isEqualTo(first)
    }

    @Test
    fun `여러 스레드가 동시에 집어도 같은 작업을 두 번 집지 않는다`() {
        val ids = (1..30).map { queue.enqueue(AiJobType.SUMMARY, note()) }
        val pool = Executors.newFixedThreadPool(8)
        val start = CountDownLatch(1)
        val futures =
            (1..8).map {
                pool.submit<List<Long>> {
                    start.await()
                    generateSequence { jobs.claimNext(listOf(AiJobType.SUMMARY), now)?.id }.toList()
                }
            }
        start.countDown()
        val claimed = futures.flatMap { it.get(30, TimeUnit.SECONDS) }
        pool.shutdown()
        assertThat(claimed).hasSize(30).doesNotHaveDuplicates().containsExactlyInAnyOrderElementsOf(ids)
        assertThat(jdbc.queryForObject("select count(*) from ai_job where status = 'RUNNING' and attempts = 1", Int::class.java)).isEqualTo(30)
    }

    @Test
    fun `두 워커가 동시에 돌아도 실행 중인 작업을 다른 워커가 집지 않는다`() {
        val first = queue.enqueue(AiJobType.SUMMARY, note())
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)
        val blocking =
            TestHandler(beforeCall = {
                entered.countDown()
                release.await(10, TimeUnit.SECONDS)
            })
        // 워커마다 자기 게이트(간격 기록)를 가진다고 보고, 간격 때문에 못 집는 경우를 빼고 집기만 확인
        val gateA = AiCallGate(usage, props, clock, sleeper)
        val gateB = AiCallGate(usage, props, clock, sleeper)
        val other = TestHandler()
        // 시작 시 복구는 앱 시작 때 한 번이므로 미리 끝내 둔다(실행 중인 작업을 복구 대상으로 보지 않게).
        val workerA = worker(blocking, callGate = gateA).apply { recover() }
        val workerB = worker(other, callGate = gateB).apply { recover() }
        val pool = Executors.newSingleThreadExecutor()
        val a = pool.submit<Boolean> { workerA.tick() }
        entered.await(10, TimeUnit.SECONDS)
        try {
            assertThat(status(first)).isEqualTo("RUNNING")
            assertThat(workerB.tick()).isFalse()
            val second = queue.enqueue(AiJobType.SUMMARY, note())
            assertThat(workerB.tick()).isTrue()
            assertThat(other.seen).containsExactly(second)
        } finally {
            release.countDown()
            assertThat(a.get(10, TimeUnit.SECONDS)).isTrue()
            pool.shutdown()
        }
        assertThat(blocking.seen).containsExactly(first)
        assertThat(status(first)).isEqualTo("DONE")
    }

    // ------------------------------------------------------------------ ③ 노트 삭제

    @Test
    fun `집은 뒤 노트가 지워졌으면 AI 를 부르지 않고 조용히 DONE`() {
        val handler = TestHandler()
        val id = queue.enqueue(AiJobType.SUMMARY, note())
        val gone = mockk<NoteService> { every { exists(any()) } returns false }
        assertThat(worker(handler, noteService = gone).tick()).isTrue()
        assertThat(job(id)["status"]).isEqualTo("DONE")
        assertThat(job(id)["last_error"]).isEqualTo(AiJobWorker.NOTE_DELETED)
        assertThat(handler.seen).isEmpty()
        assertThat(fake.calls).isZero()
        assertThat(calls()).isZero()
    }

    @Test
    fun `실행 중 노트가 지워지면(작업 행도 cascade) 예외 없이 끝난다`() {
        val n = note()
        val id = queue.enqueue(AiJobType.SUMMARY, n)
        val handler = TestHandler(beforeCall = { jdbc.update("delete from note where id = ?", n) })
        assertThat(worker(handler).tick()).isTrue()
        assertThat(jdbc.queryForObject("select count(*) from ai_job where id = ?", Int::class.java, id)).isZero()
    }

    // ------------------------------------------------------------------ ④ 상한·실패

    @Test
    fun `하루 상한에 도달했으면 호출하지 않고 LIMITED, 작업은 FAILED(AI_LIMIT_REACHED)`() {
        jdbc.update("insert into ai_usage_day values (?, ?, 0)", Date.valueOf(today), props.dailyLimit)
        val handler = TestHandler()
        val n = note()
        val id = queue.enqueue(AiJobType.SUMMARY, n)
        assertThat(worker(handler).tick()).isTrue()
        assertThat(job(id)["status"]).isEqualTo("FAILED")
        assertThat(job(id)["last_error"]).isEqualTo("AI_LIMIT_REACHED")
        assertThat(handler.written[n]).isEqualTo("LIMITED")
        assertThat(fake.calls).isZero()
        assertThat(calls()).isEqualTo(props.dailyLimit)
    }

    @Test
    fun `상한 1회 전에서 두 번 부르는 작업은 첫 호출만 하고 LIMITED`() {
        jdbc.update("insert into ai_usage_day values (?, ?, 0)", Date.valueOf(today), props.dailyLimit - 1)
        val handler = TestHandler(calls = 2)
        val n = note()
        queue.enqueue(AiJobType.SUMMARY, n)
        worker(handler).tick()
        assertThat(fake.calls).isEqualTo(1)
        assertThat(calls()).isEqualTo(props.dailyLimit)
        assertThat(handler.written[n]).isEqualTo("LIMITED")
    }

    @Test
    fun `제공자 실패는 failReason 으로 남는다`() {
        val handler = TestHandler()
        val w = worker(handler)
        val cases =
            listOf(
                FakeAiClient.Mode.CONFIG_ERROR to "AI_CONFIG_ERROR",
                FakeAiClient.Mode.TEMPORARY to "AI_TEMPORARY",
                FakeAiClient.Mode.TIMEOUT to "AI_TEMPORARY",
                FakeAiClient.Mode.INVALID_OUTPUT to "AI_INVALID_OUTPUT",
            )
        for ((mode, reason) in cases) {
            // 503·타임아웃은 게이트가 1회 다시 부르므로 두 번 실패시킨다
            if (mode == FakeAiClient.Mode.TEMPORARY || mode == FakeAiClient.Mode.TIMEOUT) fake.failNext(mode, mode) else fake.failNext(mode)
            val n = note()
            val id = queue.enqueue(AiJobType.SUMMARY, n)
            assertThat(w.tick()).isTrue()
            assertThat(job(id)["status"]).`as`(mode.name).isEqualTo("FAILED")
            assertThat(job(id)["last_error"]).`as`(mode.name).isEqualTo(reason)
            assertThat(handler.written[n]).isEqualTo("FAILED")
            clock.advance(Duration.ofMillis(props.minIntervalMs))
        }
        assertThat(calls()).isEqualTo(6)
    }

    @Test
    fun `제공자 429 가 재시도 뒤에도 429 면 그 모델을 다음 태평양 자정까지 막고 이후 작업은 호출 없이 LIMITED`() {
        val handler = TestHandler()
        val w = worker(handler)
        fake.failNext(FakeAiClient.Mode.RATE_LIMITED, FakeAiClient.Mode.RATE_LIMITED)
        val first = queue.enqueue(AiJobType.SUMMARY, note())
        w.tick()
        assertThat(job(first)["last_error"]).isEqualTo("AI_LIMIT_REACHED")
        assertThat(
            jdbc.queryForObject("select blocked_until from ai_model_block where model = ?", Timestamp::class.java, props.summaryModel)!!.toInstant(),
        ).isEqualTo(Instant.parse("2026-12-08T08:00:00Z"))
        assertThat(usage.usage().summaryBlocked).isTrue()
        assertThat(usage.usage().quizBlocked).isFalse()

        clock.advance(Duration.ofSeconds(5))
        val n = note()
        val second = queue.enqueue(AiJobType.SUMMARY, n)
        w.tick()
        assertThat(job(second)["status"]).isEqualTo("FAILED")
        assertThat(handler.written[n]).isEqualTo("LIMITED")
        assertThat(fake.calls).isEqualTo(2)
        assertThat(calls()).isEqualTo(2)
    }

    @Test
    fun `처리기가 예외를 던지면 FAILED(INTERNAL) 와 onError, 워커는 계속 돈다`() {
        val handler = TestHandler(beforeCall = { error("boom") })
        val id = queue.enqueue(AiJobType.SUMMARY, note())
        assertThat(worker(handler).tick()).isTrue()
        assertThat(job(id)["status"]).isEqualTo("FAILED")
        assertThat(job(id)["last_error"]).isEqualTo(AiJobWorker.INTERNAL)
        assertThat(handler.errors).containsExactly(id)
    }

    // ------------------------------------------------------------------ 재시작 복구

    @Test
    fun `시작 시 RUNNING 복구 - QUEUED 가 있으면 SUPERSEDED, 없으면 하나만 QUEUED 로(유니크 충돌 없음)`() {
        val a = note()
        val b = note()
        val c = note()
        val aRunning = insertJob(a, "RUNNING")
        val bRunning = insertJob(b, "RUNNING")
        val bQueued = insertJob(b, "QUEUED")
        val cOld = insertJob(c, "RUNNING")
        val cNew = insertJob(c, "RUNNING")
        val aQuiz = insertJob(a, "RUNNING", AiJobType.QUIZ)

        val handler = TestHandler()
        val w = worker(handler)
        w.recover()

        assertThat(status(aRunning)).isEqualTo("QUEUED")
        assertThat(status(aQuiz)).isEqualTo("QUEUED")
        assertThat(status(bRunning)).isEqualTo("DONE")
        assertThat(job(bRunning)["last_error"]).isEqualTo(AiJobWorker.SUPERSEDED)
        assertThat(status(bQueued)).isEqualTo("QUEUED")
        assertThat(status(cOld)).isEqualTo("DONE")
        assertThat(job(cOld)["last_error"]).isEqualTo(AiJobWorker.SUPERSEDED)
        assertThat(status(cNew)).isEqualTo("QUEUED")
        assertThat(jdbc.queryForObject("select count(*) from ai_job where status = 'RUNNING'", Int::class.java)).isZero()

        // 다시 불러도 안전, 되돌린 작업은 이어서 실행된다
        w.recover()
        assertThat(w.tick()).isTrue()
        assertThat(handler.seen).hasSize(1)
    }

    @Test
    fun `첫 틱이 복구를 먼저 한다`() {
        val n = note()
        val running = insertJob(n, "RUNNING")
        val handler = TestHandler()
        assertThat(worker(handler).tick()).isTrue()
        assertThat(handler.seen).containsExactly(running)
        assertThat(job(running)["attempts"]).isEqualTo(2)
        assertThat(status(running)).isEqualTo("DONE")
    }
}
