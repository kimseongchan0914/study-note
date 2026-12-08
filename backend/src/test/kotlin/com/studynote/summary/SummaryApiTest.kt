package com.studynote.summary

import com.fasterxml.jackson.databind.JsonNode
import com.studynote.ApiTest
import com.studynote.ClockSleeper
import com.studynote.ai.AiCallGate
import com.studynote.ai.AiClient
import com.studynote.ai.AiJobRepository
import com.studynote.ai.AiJobWorker
import com.studynote.ai.AiProperties
import com.studynote.ai.AiResult
import com.studynote.ai.FakeAiClient
import com.studynote.ai.QuizOutput
import com.studynote.ai.Question
import com.studynote.ai.SummaryOutput
import com.studynote.note.NoteRequest
import com.studynote.note.NoteService
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.test.web.servlet.MvcResult
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.sql.Date
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * B5 요약(F5): 저장 시 작업 등록·재사용, 워커가 실행 시점 본문으로 요약, 결과 쓰기 규칙(해시), 다시 생성 API.
 * AI 는 FakeAiClient(AI_PROVIDER=fake), 워커 틱은 테스트가 직접 부른다.
 */
class SummaryApiTest : ApiTest() {
    @Autowired lateinit var worker: AiJobWorker

    @Autowired lateinit var fake: FakeAiClient

    @Autowired lateinit var gate: AiCallGate

    @Autowired lateinit var sleeper: ClockSleeper

    @Autowired lateinit var props: AiProperties

    @Autowired lateinit var notes: NoteService

    @Autowired lateinit var summaries: SummaryService

    @Autowired lateinit var jobs: AiJobRepository

    @Autowired lateinit var txManager: PlatformTransactionManager

    private val today = LocalDate.parse("2026-12-07")

    @BeforeEach
    fun clean() {
        jdbc.execute("truncate note, tag, ai_usage_day, ai_model_block restart identity cascade")
        clock.setTo(Instant.parse("2026-12-08T03:00:00Z")) // 태평양 2026-12-07
        fake.reset()
        gate.reset()
        sleeper.sleeps.clear()
    }

    private val body1 = "영속성 컨텍스트는 엔티티를 저장하는 환경이다. 1차 캐시를 가진다. 변경 감지를 한다. 쓰기 지연을 한다."
    private val body2 = "트랜잭션 격리 수준은 네 가지다. READ COMMITTED 가 기본이다. 팬텀 읽기를 막으려면 SERIALIZABLE 이 필요하다."

    private fun create(
        body: String = body1,
        title: String = "노트",
        tags: List<String> = listOf("JPA"),
    ): JsonNode {
        val res = post("/api/notes", mapOf("title" to title, "body" to body, "tags" to tags))
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(201)
        return res.json()
    }

    private fun update(
        id: Long,
        body: String,
        title: String = "노트",
        tags: List<String> = listOf("JPA"),
    ): JsonNode {
        val res = put("/api/notes/$id", mapOf("title" to title, "body" to body, "tags" to tags))
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(200)
        return res.json()
    }

    private fun summary(id: Long): JsonNode = get("/api/notes/$id").json()["summary"]

    private fun summaryRow(id: Long) = jdbc.queryForMap("select status, fail_reason, source_hash from summary where note_id = ?", id)

    private fun bodyHash(id: Long) = jdbc.queryForObject("select body_hash from note where id = ?", String::class.java, id)

    private fun queuedJobs(id: Long) =
        jdbc.queryForObject("select count(*) from ai_job where note_id = ? and type = 'SUMMARY' and status = 'QUEUED'", Int::class.java, id)

    private fun allJobs(id: Long) = jdbc.queryForObject("select count(*) from ai_job where note_id = ?", Int::class.java, id)

    private fun usageRow(): Pair<Int, Int> =
        jdbc
            .query("select calls, regens from ai_usage_day where usage_date = ?", { rs, _ -> rs.getInt(1) to rs.getInt(2) }, Date.valueOf(today))
            .firstOrNull() ?: (0 to 0)

    /** 간격(4초)을 지나 틱 하나 */
    private fun tick(w: AiJobWorker = worker): Boolean {
        clock.advance(Duration.ofMillis(props.minIntervalMs))
        return w.tick()
    }

    private fun error(
        res: MvcResult,
        status: Int,
        code: String,
    ): JsonNode {
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(status)
        val err = res.json()["error"]
        assertThat(err["code"].asText()).isEqualTo(code)
        return err
    }

    // ------------------------------------------------------------------ 저장 시 작업

    @Test
    fun `노트를 만들면 즉시 PENDING 으로 응답하고 작업이 돌면 실행 시점 본문으로 DONE`() {
        val created = create()
        val id = created["id"].asLong()
        assertThat(created["summary"]["status"].asText()).isEqualTo("PENDING")
        assertThat(created["summaryRegenerated"].asBoolean()).isFalse()
        assertThat(queuedJobs(id)).isEqualTo(1)
        assertThat(fake.calls).isZero() // 저장은 AI 를 부르지 않는다

        assertThat(tick()).isTrue()
        val s = summary(id)
        assertThat(s["status"].asText()).isEqualTo("DONE")
        assertThat(s["lines"].map { it.asText() })
            .containsExactly("영속성 컨텍스트는 엔티티를 저장하는 환경이다.", "1차 캐시를 가진다.", "변경 감지를 한다.")
        assertThat(s["failReason"].isNull).isTrue()
        assertThat(summaryRow(id)["source_hash"]).isEqualTo(bodyHash(id))
        assertThat(jdbc.queryForObject("select status from ai_job where note_id = ?", String::class.java, id)).isEqualTo("DONE")
        assertThat(usageRow()).isEqualTo(1 to 0)
        // 목록의 summaryStatus 도 같다
        assertThat(get("/api/notes").json()["items"][0]["summaryStatus"].asText()).isEqualTo("DONE")
    }

    @Test
    fun `본문을 연속으로 바꾸면 대기 작업 하나를 재사용하고 AI 호출은 1회, 마지막 본문으로 요약`() {
        val id = create()["id"].asLong()
        assertThat(update(id, "$body2 첫 수정.")["summaryRegenerated"].asBoolean()).isTrue()
        val last = update(id, body2)
        assertThat(last["summaryRegenerated"].asBoolean()).isTrue()
        assertThat(last["summary"]["status"].asText()).isEqualTo("PENDING")
        assertThat(queuedJobs(id)).isEqualTo(1)
        assertThat(allJobs(id)).isEqualTo(1)

        assertThat(tick()).isTrue()
        assertThat(tick()).isFalse()
        assertThat(fake.calls).isEqualTo(1)
        assertThat(summary(id)["lines"][0].asText()).isEqualTo("트랜잭션 격리 수준은 네 가지다.")
        assertThat(summaryRow(id)["source_hash"]).isEqualTo(bodyHash(id))
    }

    @Test
    fun `제목·태그만 바꾸면 작업을 넣지 않고 요약도 그대로`() {
        val id = create()["id"].asLong()
        tick()
        assertThat(summary(id)["status"].asText()).isEqualTo("DONE")

        val d = update(id, body1, title = "새 제목", tags = listOf("Spring", "DB"))
        assertThat(d["summaryRegenerated"].asBoolean()).isFalse()
        assertThat(d["summary"]["status"].asText()).isEqualTo("DONE")
        assertThat(queuedJobs(id)).isZero()
        assertThat(allJobs(id)).isEqualTo(1)
        assertThat(tick()).isFalse()
        assertThat(fake.calls).isEqualTo(1)
    }

    @Test
    fun `실행 중(QUEUED → RUNNING 후)에 본문을 바꾸면 새 대기 작업이 생긴다`() {
        val id = create()["id"].asLong()
        jdbc.update("update ai_job set status = 'RUNNING' where note_id = ?", id)
        update(id, body2)
        assertThat(queuedJobs(id)).isEqualTo(1)
        assertThat(allJobs(id)).isEqualTo(2)
    }

    // ------------------------------------------------------------------ 결과 쓰기 규칙

    /** 요약 호출 도중 [during]을 실행하는 클라이언트(그 밖은 fake 그대로) */
    private fun clientDuring(during: () -> Unit) =
        object : AiClient {
            override fun summarize(body: String): AiResult<SummaryOutput> {
                during()
                return fake.summarize(body)
            }

            override fun generateQuiz(
                body: String,
                count: Int,
                keep: List<Question>,
                model: String?,
            ): AiResult<QuizOutput> = error("not used")
        }

    private fun workerWith(client: AiClient) =
        AiJobWorker(jobs, gate, notes, clock, txManager, listOf(SummaryHandler(notes, summaries, client, props, txManager)))

    @Test
    fun `실행 중 본문이 바뀌면 결과(DONE)를 버리고 PENDING 유지, 대기 작업이 최신 본문으로 다시 만든다`() {
        val id = create()["id"].asLong()
        val w = workerWith(clientDuring { notes.update(id, NoteRequest("노트", body2, listOf("JPA"))) })
        assertThat(tick(w)).isTrue()

        assertThat(summary(id)["status"].asText()).isEqualTo("PENDING")
        assertThat(summary(id)["lines"].isNull).isTrue()
        assertThat(summaryRow(id)["source_hash"]).isNull()
        assertThat(queuedJobs(id)).isEqualTo(1)

        // 다음 작업은 바뀐 본문으로(이번엔 본문을 바꾸지 않는 워커)
        assertThat(tick()).isTrue()
        assertThat(summary(id)["status"].asText()).isEqualTo("DONE")
        assertThat(summary(id)["lines"][0].asText()).isEqualTo("트랜잭션 격리 수준은 네 가지다.")
        assertThat(summaryRow(id)["source_hash"]).isEqualTo(bodyHash(id))
    }

    @Test
    fun `실행 중 본문이 바뀌면 실패·한도 결과도 버리고 PENDING 유지`() {
        for (mode in listOf(FakeAiClient.Mode.CONFIG_ERROR, FakeAiClient.Mode.RATE_LIMITED)) {
            val id = create()["id"].asLong()
            // 429 는 게이트가 1회 다시 부르므로 두 번
            if (mode == FakeAiClient.Mode.RATE_LIMITED) fake.failNext(mode, mode) else fake.failNext(mode)
            val w = workerWith(clientDuring { notes.update(id, NoteRequest("노트", "$body2 $mode", listOf("JPA"))) })
            assertThat(tick(w)).isTrue()
            assertThat(summary(id)["status"].asText()).`as`(mode.name).isEqualTo("PENDING")
            assertThat(summary(id)["failReason"].isNull).isTrue()
            assertThat(queuedJobs(id)).isEqualTo(1)
            jdbc.execute("truncate ai_model_block")
        }
    }

    @Test
    fun `결과를 쓰려는 순간 본문 저장이 진행 중이면 그 커밋을 기다린 뒤 바뀐 해시를 보고 버린다`() {
        val id = create()["id"].asLong()
        val aiReturned = CountDownLatch(1)
        val saving = CountDownLatch(1)
        val commit = CountDownLatch(1)
        val pool = Executors.newFixedThreadPool(2)
        try {
            // 워커: AI 호출이 끝나면(옛 본문 기준 결과) 저장 트랜잭션이 본문을 바꿀 때까지 기다렸다가 결과를 쓰러 간다
            val w = workerWith(clientDuring { aiReturned.countDown().also { saving.await(10, TimeUnit.SECONDS) } })
            clock.advance(Duration.ofMillis(props.minIntervalMs))
            val tickDone = pool.submit<Boolean> { w.tick() }
            aiReturned.await(10, TimeUnit.SECONDS)
            // 저장 트랜잭션: 본문을 바꾸고 커밋하지 않은 채 멈춤
            val save =
                pool.submit {
                    TransactionTemplate(txManager).executeWithoutResult {
                        notes.update(id, NoteRequest("노트", body2, listOf("JPA")))
                        saving.countDown()
                        commit.await(10, TimeUnit.SECONDS)
                    }
                }
            saving.await(10, TimeUnit.SECONDS)
            // 워커는 노트 행 FOR SHARE 에서 저장 커밋을 기다린다
            Thread.sleep(300)
            assertThat(tickDone.isDone).isFalse()
            commit.countDown()
            save.get(10, TimeUnit.SECONDS)
            assertThat(tickDone.get(10, TimeUnit.SECONDS)).isTrue()
        } finally {
            commit.countDown()
            saving.countDown()
            pool.shutdown()
        }
        assertThat(summary(id)["status"].asText()).isEqualTo("PENDING")
        assertThat(queuedJobs(id)).isEqualTo(1)
        assertThat(tick()).isTrue()
        assertThat(summaryRow(id)["source_hash"]).isEqualTo(NoteService.sha256(body2))
    }

    @Test
    fun `저장이 대기 작업을 재사용하는 동안(커밋 전) 워커는 그 작업을 집지 않는다`() {
        val id = create()["id"].asLong()
        val reused = CountDownLatch(1)
        val commit = CountDownLatch(1)
        val pool = Executors.newSingleThreadExecutor()
        try {
            val save =
                pool.submit {
                    TransactionTemplate(txManager).executeWithoutResult {
                        notes.update(id, NoteRequest("노트", body2, listOf("JPA")))
                        reused.countDown()
                        commit.await(10, TimeUnit.SECONDS)
                    }
                }
            reused.await(10, TimeUnit.SECONDS)
            // 옛 본문으로 집어 가지 않는다(SKIP LOCKED)
            assertThat(tick()).isFalse()
            commit.countDown()
            save.get(10, TimeUnit.SECONDS)
        } finally {
            commit.countDown()
            pool.shutdown()
        }
        assertThat(tick()).isTrue()
        assertThat(summary(id)["status"].asText()).isEqualTo("DONE")
        assertThat(summaryRow(id)["source_hash"]).isEqualTo(NoteService.sha256(body2))
        assertThat(fake.calls).isEqualTo(1)
    }

    @Test
    fun `실행 중 노트가 지워지면 예외 없이 끝난다`() {
        val id = create()["id"].asLong()
        val w = workerWith(clientDuring { notes.delete(id) })
        assertThat(tick(w)).isTrue()
        assertThat(jdbc.queryForObject("select count(*) from summary", Int::class.java)).isZero()
    }

    // ------------------------------------------------------------------ 실패·한도·형식

    @Test
    fun `AI 실패는 FAILED 와 failReason, 한도는 LIMITED`() {
        val cases =
            listOf(
                arrayOf(FakeAiClient.Mode.CONFIG_ERROR) to ("FAILED" to "AI_CONFIG_ERROR"),
                arrayOf(FakeAiClient.Mode.TEMPORARY, FakeAiClient.Mode.TIMEOUT) to ("FAILED" to "AI_TEMPORARY"),
                arrayOf(FakeAiClient.Mode.RATE_LIMITED, FakeAiClient.Mode.RATE_LIMITED) to ("LIMITED" to "AI_LIMIT_REACHED"),
            )
        for ((modes, expected) in cases) {
            val id = create()["id"].asLong()
            fake.failNext(*modes)
            assertThat(tick()).isTrue()
            val s = summary(id)
            assertThat(s["status"].asText()).`as`(modes.toList().toString()).isEqualTo(expected.first)
            assertThat(s["failReason"].asText()).isEqualTo(expected.second)
            assertThat(s["lines"].isNull).isTrue()
            assertThat(summaryRow(id)["source_hash"]).isEqualTo(bodyHash(id))
            assertThat(jdbc.queryForObject("select last_error from ai_job where note_id = ?", String::class.java, id)).isEqualTo(expected.second)
        }
    }

    @Test
    fun `하루 상한이면 AI 를 부르지 않고 LIMITED`() {
        val id = create()["id"].asLong()
        jdbc.update("insert into ai_usage_day values (?, ?, 0)", Date.valueOf(today), props.dailyLimit)
        tick()
        assertThat(summary(id)["status"].asText()).isEqualTo("LIMITED")
        assertThat(summary(id)["failReason"].asText()).isEqualTo("AI_LIMIT_REACHED")
        assertThat(fake.calls).isZero()
    }

    /** 고정 줄 수를 돌려주는 클라이언트(형식 검증 확인용) */
    private fun linesClient(vararg counts: Int): Pair<AiClient, () -> Int> {
        val plan = ArrayDeque(counts.toList())
        var n = 0
        val c =
            object : AiClient {
                override fun summarize(body: String): AiResult<SummaryOutput> {
                    n++
                    val count = plan.removeFirstOrNull() ?: 3
                    return AiResult.Success(SummaryOutput((1..count).map { " 문장 $it. " }))
                }

                override fun generateQuiz(
                    body: String,
                    count: Int,
                    keep: List<Question>,
                    model: String?,
                ): AiResult<QuizOutput> = error("not used")
            }
        return c to { n }
    }

    @Test
    fun `줄 수가 3~5 가 아니면 1회 다시 요청하고 통과하면 DONE(앞뒤 공백 제거)`() {
        val id = create()["id"].asLong()
        val (c, count) = linesClient(2, 5)
        assertThat(tick(workerWith(c))).isTrue()
        assertThat(count()).isEqualTo(2)
        assertThat(summary(id)["status"].asText()).isEqualTo("DONE")
        assertThat(summary(id)["lines"].map { it.asText() }).containsExactly("문장 1.", "문장 2.", "문장 3.", "문장 4.", "문장 5.")
        // 형식 재시도도 호출 1회로 센다
        assertThat(usageRow().first).isEqualTo(2)
    }

    @Test
    fun `형식이 두 번 다 틀리면 FAILED(AI_INVALID_OUTPUT)`() {
        val id = create()["id"].asLong()
        val (c, count) = linesClient(6, 1)
        tick(workerWith(c))
        assertThat(count()).isEqualTo(2)
        assertThat(summary(id)["status"].asText()).isEqualTo("FAILED")
        assertThat(summary(id)["failReason"].asText()).isEqualTo("AI_INVALID_OUTPUT")

        val other = create()["id"].asLong()
        fake.failNext(FakeAiClient.Mode.INVALID_OUTPUT, FakeAiClient.Mode.INVALID_OUTPUT)
        tick()
        assertThat(summary(other)["failReason"].asText()).isEqualTo("AI_INVALID_OUTPUT")
        assertThat(fake.calls).isEqualTo(2)
    }

    @Test
    fun `처리기가 예외로 끝나면 PENDING 에 남지 않고 FAILED(AI_TEMPORARY)`() {
        val id = create()["id"].asLong()
        assertThat(tick(workerWith(clientDuring { error("boom") }))).isTrue()
        assertThat(summary(id)["status"].asText()).isEqualTo("FAILED")
        assertThat(summary(id)["failReason"].asText()).isEqualTo("AI_TEMPORARY")
    }

    // ------------------------------------------------------------------ 다시 생성

    private fun regenerate(id: Long) = post("/api/notes/$id/summary/regenerate", "")

    @Test
    fun `다시 생성 - 202 PENDING, 요청 시점에 regens +1, 작업이 돌면 DONE`() {
        val id = create()["id"].asLong()
        tick()
        val res = regenerate(id)
        assertThat(res.status).isEqualTo(202)
        assertThat(res.json().toString()).isEqualTo("""{"status":"PENDING"}""")
        assertThat(summary(id)["status"].asText()).isEqualTo("PENDING")
        assertThat(usageRow()).isEqualTo(1 to 1)
        assertThat(queuedJobs(id)).isEqualTo(1)
        assertThat(tick()).isTrue()
        assertThat(summary(id)["status"].asText()).isEqualTo("DONE")
        assertThat(usageRow()).isEqualTo(2 to 1)
    }

    @Test
    fun `FAILED·LIMITED 에서도 다시 생성할 수 있다`() {
        for (status in listOf("FAILED", "LIMITED")) {
            val id = create()["id"].asLong()
            tick()
            jdbc.update("update summary set status = ?, fail_reason = 'AI_TEMPORARY', lines = null where note_id = ?", status, id)
            assertThat(regenerate(id).status).isEqualTo(202)
            assertThat(summary(id)["status"].asText()).isEqualTo("PENDING")
            assertThat(summary(id)["failReason"].isNull).isTrue()
        }
        assertThat(usageRow().second).isEqualTo(2)
    }

    @Test
    fun `이미 PENDING 이면 아무것도 하지 않고 현재 상태(PENDING) - 재생성 횟수도 그대로`() {
        val id = create()["id"].asLong()
        val res = regenerate(id)
        assertThat(res.status).isEqualTo(202)
        assertThat(res.json()["status"].asText()).isEqualTo("PENDING")
        assertThat(usageRow()).isEqualTo(0 to 0)
        assertThat(allJobs(id)).isEqualTo(1)

        // 연속 두 번: 두 번째는 PENDING 이라 세지 않는다
        tick()
        regenerate(id)
        regenerate(id)
        assertThat(usageRow().second).isEqualTo(1)
        assertThat(queuedJobs(id)).isEqualTo(1)
    }

    @Test
    fun `하루 상한이면 429 AI_LIMIT_REACHED(DAILY) 이고 요약 상태·재생성 횟수는 그대로`() {
        val id = create()["id"].asLong()
        tick()
        jdbc.update("update ai_usage_day set calls = ? where usage_date = ?", props.dailyLimit, Date.valueOf(today))
        val err = error(regenerate(id), 429, "AI_LIMIT_REACHED")
        assertThat(err["meta"]["reason"].asText()).isEqualTo("DAILY")
        assertThat(err["meta"]["resetAt"].asText()).isEqualTo("2026-12-08T08:00:00Z")
        assertThat(summary(id)["status"].asText()).isEqualTo("DONE")
        assertThat(usageRow().second).isZero()
        assertThat(queuedJobs(id)).isZero()
    }

    @Test
    fun `요약 모델이 구글 429 로 막혀 있으면 429(PROVIDER), 재생성 상한이면 429(REGEN) - 상태 그대로`() {
        val id = create()["id"].asLong()
        tick()
        jdbc.update("insert into ai_model_block values (?, ?)", props.summaryModel, java.sql.Timestamp.from(Instant.parse("2026-12-08T08:00:00Z")))
        assertThat(error(regenerate(id), 429, "AI_LIMIT_REACHED")["meta"]["reason"].asText()).isEqualTo("PROVIDER")
        jdbc.execute("truncate ai_model_block")

        jdbc.update("update ai_usage_day set regens = ? where usage_date = ?", props.dailyRegenLimit, Date.valueOf(today))
        assertThat(error(regenerate(id), 429, "AI_LIMIT_REACHED")["meta"]["reason"].asText()).isEqualTo("REGEN")
        assertThat(summary(id)["status"].asText()).isEqualTo("DONE")
        assertThat(usageRow().second).isEqualTo(props.dailyRegenLimit)
        assertThat(queuedJobs(id)).isZero()
    }

    @Test
    fun `없는 노트는 404`() {
        error(regenerate(999_999), 404, "NOT_FOUND")
        assertThat(usageRow()).isEqualTo(0 to 0)
    }
}
