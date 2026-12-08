package com.studynote.quiz

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.core.type.TypeReference
import com.studynote.ApiTest
import com.studynote.ClockSleeper
import com.studynote.ai.AiCallGate
import com.studynote.ai.AiClient
import com.studynote.ai.AiJobRepository
import com.studynote.ai.AiJobWorker
import com.studynote.ai.AiProperties
import com.studynote.ai.AiResult
import com.studynote.ai.AiUsageService
import com.studynote.ai.FakeAiClient
import com.studynote.ai.FakeAiClient.Mode
import com.studynote.ai.QuizOutput
import com.studynote.ai.Question
import com.studynote.ai.SummaryOutput
import com.studynote.ai.AiJobQueue
import com.studynote.common.PlainText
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
 * B6 퀴즈 생성(F6): POST/GET /api/notes/{id}/quiz, 현재 퀴즈(최근 READY)·생성 상태, QuizHandler(형식 재시도·근거 재요청·예비 모델),
 * 결과 쓰기 규칙(그 퀴즈 행에만, source_hash = 실행 시점 본문 해시 → stale). AI 는 FakeAiClient, 워커 틱은 테스트가 직접 부른다.
 * 워커는 QUIZ 처리기만 가진 것으로 만든다(노트 저장 때 생기는 SUMMARY 작업과 섞이지 않게).
 */
class QuizApiTest : ApiTest() {
    @Autowired lateinit var fake: FakeAiClient

    @Autowired lateinit var gate: AiCallGate

    @Autowired lateinit var sleeper: ClockSleeper

    @Autowired lateinit var props: AiProperties

    @Autowired lateinit var notes: NoteService

    @Autowired lateinit var quizzes: QuizService

    @Autowired lateinit var usage: AiUsageService

    @Autowired lateinit var jobs: AiJobRepository

    @Autowired lateinit var txManager: PlatformTransactionManager

    @Autowired lateinit var reads: QuizReadRepository

    @Autowired lateinit var quizRepo: QuizRepository

    @Autowired lateinit var queue: AiJobQueue

    private val today = LocalDate.parse("2026-12-07")

    @BeforeEach
    fun clean() {
        jdbc.execute("truncate note, tag, ai_usage_day, ai_model_block restart identity cascade")
        clock.setTo(Instant.parse("2026-12-08T03:00:00Z")) // 태평양 2026-12-07
        fake.reset()
        gate.reset()
        sleeper.sleeps.clear()
    }

    private val s1 = "영속성 컨텍스트는 엔티티를 영구 저장하는 환경이다."
    private val s2 = "영속성 컨텍스트는 1차 캐시를 가지고 있어서 같은 엔티티를 다시 조회하지 않는다."
    private val s3 = "트랜잭션을 커밋하는 순간 쓰기 지연 저장소의 SQL 을 데이터베이스에 보낸다."
    private val body1 = "# 영속성\n$s1 $s2 $s3"
    private val body2 = "트랜잭션 격리 수준은 모두 네 가지로 나뉜다. READ COMMITTED 가 대부분 데이터베이스의 기본이다. 팬텀 읽기를 막으려면 SERIALIZABLE 이 필요하다."

    private fun create(body: String = body1): Long {
        val res = post("/api/notes", mapOf("title" to "노트", "body" to body, "tags" to listOf("JPA")))
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(201)
        return res.json()["id"].asLong()
    }

    private fun update(
        id: Long,
        body: String,
    ) = assertThat(put("/api/notes/$id", mapOf("title" to "노트", "body" to body, "tags" to listOf("JPA"))).status).isEqualTo(200)

    private fun requestQuiz(
        id: Long,
        regenerate: Boolean = false,
    ): MvcResult = post("/api/notes/$id/quiz", mapOf("regenerate" to regenerate))

    private fun quizView(id: Long): JsonNode {
        val res = get("/api/notes/$id/quiz")
        assertThat(res.status).isEqualTo(200)
        return res.json()
    }

    private fun detail(id: Long): JsonNode = get("/api/notes/$id").json()

    private fun quizRows(noteId: Long) =
        jdbc.queryForList("select id, status, fail_reason, source_hash from quiz where note_id = ? order by id", noteId)

    private fun storedQuestions(quizId: Long): List<Question> =
        mapper.readValue(
            jdbc.queryForObject("select questions::text from quiz where id = ?", String::class.java, quizId),
            object : TypeReference<List<Question>>() {},
        )

    private fun quizJobs(noteId: Long) =
        jdbc.queryForList("select status, target_id, last_error from ai_job where note_id = ? and type = 'QUIZ' order by id", noteId)

    private fun usageRow(): Pair<Int, Int> =
        jdbc
            .query("select calls, regens from ai_usage_day where usage_date = ?", { rs, _ -> rs.getInt(1) to rs.getInt(2) }, Date.valueOf(today))
            .firstOrNull() ?: (0 to 0)

    private fun bodyHash(id: Long) = jdbc.queryForObject("select body_hash from note where id = ?", String::class.java, id)

    private fun worker(
        client: AiClient = fake,
        p: AiProperties = props,
    ) = AiJobWorker(jobs, gate, notes, clock, txManager, listOf(QuizHandler(notes, quizzes, client, p)))

    /** 설정 [p](예: 예비 모델 있음)로 동작하는 사용량 서비스 */
    private fun usageWith(p: AiProperties) = AiUsageService(org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate(jdbc), p, clock)

    /** 설정 [p]로 퀴즈 POST 와 같은 요청(사전 확인이 예비 모델을 보게) */
    private fun requestWith(
        p: AiProperties,
        id: Long,
        regenerate: Boolean = false,
    ) = QuizService(reads, quizRepo, queue, usageWith(p), p, clock).request(id, regenerate)

    /** 간격(4초)을 지나 틱 하나(QUIZ 처리기만) */
    private fun tick(w: AiJobWorker = worker()): Boolean {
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

    /** 노트를 만들고 퀴즈를 하나 READY 로 만든다. 반환: (노트 id, 퀴즈 id) */
    private fun readyQuiz(body: String = body1): Pair<Long, Long> {
        val id = create(body)
        assertThat(requestQuiz(id).status).isEqualTo(202)
        assertThat(tick()).isTrue()
        val quizId = quizView(id)["quiz"]["id"].asLong()
        fake.reset()
        return id to quizId
    }

    // ------------------------------------------------------------------ 생성·조회

    @Test
    fun `처음 퀴즈 요청은 202 GENERATING, 작업이 돌면 READY 이고 GET 과 상세에 현재 퀴즈로 보인다`() {
        val id = create()
        val before = detail(id)
        assertThat(before["quiz"].isNull).isTrue()
        assertThat(before["quizGeneration"]["status"].asText()).isEqualTo("IDLE")

        val res = requestQuiz(id)
        assertThat(res.status).isEqualTo(202)
        val started = res.json()
        assertThat(started["noteId"].asLong()).isEqualTo(id)
        assertThat(started["quiz"].isNull).isTrue()
        assertThat(started["quizGeneration"]["status"].asText()).isEqualTo("GENERATING")
        assertThat(started["quizGeneration"]["expectedQuestionCount"].asInt()).isEqualTo(3)
        assertThat(fake.calls).isZero() // 요청은 AI 를 부르지 않는다
        assertThat(usageRow()).isEqualTo(0 to 0) // 처음 생성은 재생성 횟수에 안 셈
        val quizId = quizRows(id).single()["id"] as Long
        assertThat(quizJobs(id).single()["target_id"]).isEqualTo(quizId)
        assertThat(detail(id)["quizGeneration"]["status"].asText()).isEqualTo("GENERATING")

        assertThat(tick()).isTrue()
        assertThat(fake.calls).isEqualTo(1)
        assertThat(usageRow()).isEqualTo(1 to 0)
        assertThat(quizRows(id).single()["status"]).isEqualTo("READY")
        assertThat(quizRows(id).single()["source_hash"]).isEqualTo(bodyHash(id))
        assertThat(quizJobs(id).single()["status"]).isEqualTo("DONE")

        val view = quizView(id)
        assertThat(view.fieldNames().asSequence().toList()).containsExactly("noteId", "quiz", "quizGeneration")
        assertThat(view["quiz"]["id"].asLong()).isEqualTo(quizId)
        assertThat(view["quiz"]["stale"].asBoolean()).isFalse()
        assertThat(view["quiz"]["questions"]).hasSize(3)
        assertThat(view["quizGeneration"]["status"].asText()).isEqualTo("IDLE")
        assertThat(view["quizGeneration"]["failReason"].isNull).isTrue()

        val d = detail(id)
        assertThat(d["quiz"]["id"].asLong()).isEqualTo(quizId)
        assertThat(d["quiz"]["stale"].asBoolean()).isFalse()
        assertThat(d["quiz"]["questionCount"].asInt()).isEqualTo(3)
        assertThat(d["quizGeneration"]["status"].asText()).isEqualTo("IDLE")
    }

    @Test
    fun `응답에는 정답·해설·근거가 없다(index·question·options 만)`() {
        val (id, _) = readyQuiz()
        val raw = get("/api/notes/$id/quiz").response.getContentAsString(Charsets.UTF_8)
        assertThat(raw).doesNotContain("answerIndex").doesNotContain("explanation").doesNotContain("evidence")
        quizView(id)["quiz"]["questions"].forEachIndexed { i, q ->
            assertThat(q.fieldNames().asSequence().toList()).containsExactly("index", "question", "options")
            assertThat(q["index"].asInt()).isEqualTo(i)
            assertThat(q["options"]).hasSize(4)
        }
        // POST 응답도 같은 QuizView
        val again = requestQuiz(id).response.getContentAsString(Charsets.UTF_8)
        assertThat(again).doesNotContain("answerIndex").doesNotContain("explanation").doesNotContain("evidence")
        // 상세는 문항 수만
        assertThat(get("/api/notes/$id").response.getContentAsString(Charsets.UTF_8)).doesNotContain("answerIndex")
    }

    @Test
    fun `본문 800자 미만은 3문항, 800자 이상은 5문항`() {
        val short = s1 + " " + "가".repeat(799 - s1.length - 1)
        assertThat(short.length).isEqualTo(799)
        val (shortId, shortQuiz) = readyQuiz(short)
        assertThat(storedQuestions(shortQuiz)).hasSize(3)
        assertThat(quizView(shortId)["quizGeneration"]["expectedQuestionCount"].asInt()).isEqualTo(3)

        val long = "$s1 $s2 $s3 " + "나".repeat(800)
        val (longId, longQuiz) = readyQuiz(long)
        assertThat(storedQuestions(longQuiz)).hasSize(5)
        assertThat(quizView(longId)["quiz"]["questions"]).hasSize(5)
        assertThat(detail(longId)["quiz"]["questionCount"].asInt()).isEqualTo(5)
        assertThat(quizView(longId)["quizGeneration"]["expectedQuestionCount"].asInt()).isEqualTo(5)
    }

    @Test
    fun `현재 퀴즈가 있으면 regenerate=false 는 새로 만들지 않고 200 으로 그대로 준다`() {
        val (id, quizId) = readyQuiz()
        val res = requestQuiz(id)
        assertThat(res.status).isEqualTo(200)
        assertThat(res.json()["quiz"]["id"].asLong()).isEqualTo(quizId)
        // 본문 없는 요청도 regenerate=false 로 본다
        val noBody = send(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/notes/$id/quiz"), withCsrf = true)
        assertThat(noBody.status).isEqualTo(200)
        assertThat(quizRows(id)).hasSize(1)
        assertThat(fake.calls).isZero()
    }

    @Test
    fun `노트가 없으면 404`() {
        error(requestQuiz(999), 404, "NOT_FOUND")
        error(get("/api/notes/999/quiz"), 404, "NOT_FOUND")
    }

    // ------------------------------------------------------------------ 두 번 눌러도 하나

    @Test
    fun `같은 노트의 QUIZ 대기 작업이 남아 있으면 POST 는 500 대신 그 작업을 새 퀴즈에 재사용해 202 GENERATING, 재생성 횟수는 안 센다`() {
        val (id, oldQuiz) = readyQuiz()
        // 생성 중이 아닌데 QUEUED 작업이 남은 상태(예: 재시작 복구로 되돌아온 작업)
        val jobId =
            jdbc.queryForObject(
                """
                insert into ai_job(type, note_id, target_id, status, attempts, run_after, created_at, updated_at)
                values ('QUIZ', ?, ?, 'QUEUED', 1, ?, ?, ?) returning id
                """.trimIndent(),
                Long::class.java,
                id,
                oldQuiz,
                *Array(3) { java.sql.Timestamp.from(Instant.now(clock)) },
            )!!
        val usageBefore = usageRow()

        val res = requestQuiz(id, regenerate = true)
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(202)
        assertThat(res.json()["quizGeneration"]["status"].asText()).isEqualTo("GENERATING")
        assertThat(res.json()["quiz"]["id"].asLong()).isEqualTo(oldQuiz) // 이전 퀴즈는 계속 풀 수 있다
        assertThat(usageRow()).isEqualTo(usageBefore) // regens 그대로
        val newQuiz = quizRows(id).last()["id"] as Long
        assertThat(newQuiz).isGreaterThan(oldQuiz)
        val queued = quizJobs(id).filter { it["status"] == "QUEUED" }
        assertThat(queued).hasSize(1)
        assertThat(queued.single()["target_id"]).isEqualTo(newQuiz)
        assertThat(jdbc.queryForObject("select id from ai_job where status = 'QUEUED' and type = 'QUIZ' and note_id = ?", Long::class.java, id)).isEqualTo(jobId)

        assertThat(tick()).isTrue()
        assertThat(quizView(id)["quiz"]["id"].asLong()).isEqualTo(newQuiz)
        assertThat(quizRows(id).first()["status"]).isEqualTo("READY") // 이전 퀴즈 행은 그대로
    }

    @Test
    fun `생성 중에 다시 눌러도(처음·다시 만들기 모두) 퀴즈 행과 작업은 하나, 재생성 횟수도 안 센다`() {
        val id = create()
        assertThat(requestQuiz(id).status).isEqualTo(202)
        val second = requestQuiz(id)
        assertThat(second.status).isEqualTo(200)
        assertThat(second.json()["quizGeneration"]["status"].asText()).isEqualTo("GENERATING")
        assertThat(requestQuiz(id, regenerate = true).status).isEqualTo(200)
        assertThat(quizRows(id)).hasSize(1)
        assertThat(quizJobs(id)).hasSize(1)
        assertThat(usageRow()).isEqualTo(0 to 0)

        assertThat(tick()).isTrue()
        assertThat(tick()).isFalse()
        assertThat(fake.calls).isEqualTo(1)
    }

    @Test
    fun `동시에 두 요청이 와도 노트 FOR UPDATE 로 생성은 하나`() {
        val id = create()
        val locked = CountDownLatch(1)
        val commit = CountDownLatch(1)
        val pool = Executors.newFixedThreadPool(2)
        try {
            val first =
                pool.submit<Boolean> {
                    TransactionTemplate(txManager).execute {
                        val started = quizzes.request(id, regenerate = true).first
                        locked.countDown()
                        commit.await(10, TimeUnit.SECONDS)
                        started
                    }
                }
            locked.await(10, TimeUnit.SECONDS)
            val second = pool.submit<Boolean> { quizzes.request(id, regenerate = true).first }
            Thread.sleep(300)
            assertThat(second.isDone).`as`("두 번째 요청은 노트 행 잠금을 기다린다").isFalse()
            commit.countDown()
            assertThat(first.get(10, TimeUnit.SECONDS)).isTrue()
            assertThat(second.get(10, TimeUnit.SECONDS)).isFalse()
        } finally {
            commit.countDown()
            pool.shutdown()
        }
        assertThat(quizRows(id)).hasSize(1)
        assertThat(quizJobs(id)).hasSize(1)
        assertThat(usageRow().second).isEqualTo(1) // 재생성은 시작한 요청 하나만 셌다
    }

    // ------------------------------------------------------------------ 다시 만들기·stale

    @Test
    fun `다시 만들기가 실패해도 이전 READY 퀴즈는 그대로 풀 수 있고 생성 상태는 FAILED`() {
        val (id, oldQuiz) = readyQuiz()

        val res = requestQuiz(id, regenerate = true)
        assertThat(res.status).isEqualTo(202)
        assertThat(res.json()["quiz"]["id"].asLong()).isEqualTo(oldQuiz) // 만드는 동안에도 이전 퀴즈
        assertThat(res.json()["quizGeneration"]["status"].asText()).isEqualTo("GENERATING")
        assertThat(usageRow().second).isEqualTo(1) // 요청 시점에 재생성 +1

        fake.failNext(Mode.CONFIG_ERROR)
        assertThat(tick()).isTrue()
        val view = quizView(id)
        assertThat(view["quiz"]["id"].asLong()).isEqualTo(oldQuiz)
        assertThat(view["quiz"]["questions"]).hasSize(3)
        assertThat(view["quizGeneration"]["status"].asText()).isEqualTo("FAILED")
        assertThat(view["quizGeneration"]["failReason"].asText()).isEqualTo("AI_CONFIG_ERROR")
        assertThat(detail(id)["quiz"]["id"].asLong()).isEqualTo(oldQuiz)
        assertThat(detail(id)["quizGeneration"]["status"].asText()).isEqualTo("FAILED")
        assertThat(quizJobs(id).last()["status"]).isEqualTo("FAILED")
        assertThat(quizJobs(id).last()["last_error"]).isEqualTo("AI_CONFIG_ERROR")

        // 다시 만들기 성공 → 새 퀴즈가 현재 퀴즈, 생성 상태 IDLE
        assertThat(requestQuiz(id, regenerate = true).status).isEqualTo(202)
        assertThat(tick()).isTrue()
        val newer = quizView(id)
        assertThat(newer["quiz"]["id"].asLong()).isGreaterThan(oldQuiz)
        assertThat(newer["quizGeneration"]["status"].asText()).isEqualTo("IDLE")
        assertThat(usageRow().second).isEqualTo(2)
    }

    @Test
    fun `본문을 바꾸면 현재 퀴즈는 stale, regenerate=false 는 stale 이어도 그대로, 다시 만들면 새 본문 기준`() {
        val (id, quizId) = readyQuiz()
        update(id, body2)
        assertThat(detail(id)["quiz"]["stale"].asBoolean()).isTrue()
        assertThat(quizView(id)["quiz"]["stale"].asBoolean()).isTrue()

        val same = requestQuiz(id)
        assertThat(same.status).isEqualTo(200)
        assertThat(same.json()["quiz"]["id"].asLong()).isEqualTo(quizId)
        assertThat(same.json()["quiz"]["stale"].asBoolean()).isTrue()

        assertThat(requestQuiz(id, regenerate = true).status).isEqualTo(202)
        assertThat(tick()).isTrue()
        val view = quizView(id)
        assertThat(view["quiz"]["id"].asLong()).isNotEqualTo(quizId)
        assertThat(view["quiz"]["stale"].asBoolean()).isFalse()
        assertThat(quizRows(id).last()["source_hash"]).isEqualTo(bodyHash(id))
    }

    @Test
    fun `제목·태그만 바꾸면 stale 아님`() {
        val (id, _) = readyQuiz()
        assertThat(put("/api/notes/$id", mapOf("title" to "새 제목", "body" to body1, "tags" to listOf("Spring"))).status).isEqualTo(200)
        assertThat(detail(id)["quiz"]["stale"].asBoolean()).isFalse()
    }

    @Test
    fun `퀴즈는 실행 시점 본문으로 만든다 - 요청 뒤 실행 전에 본문이 바뀌면 새 본문 기준(stale 아님)`() {
        val id = create()
        assertThat(requestQuiz(id).status).isEqualTo(202)
        update(id, body2)
        assertThat(tick()).isTrue()
        val quizId = quizView(id)["quiz"]["id"].asLong()
        assertThat(quizView(id)["quiz"]["stale"].asBoolean()).isFalse()
        assertThat(storedQuestions(quizId).map { it.evidence }).allSatisfy { assertThat(body2).contains(it) }
    }

    @Test
    fun `AI 호출 중 본문이 바뀌면 READY 로 저장하되 stale 로 보인다`() {
        val id = create()
        assertThat(requestQuiz(id).status).isEqualTo(202)
        val w = worker(clientDuring { notes.update(id, NoteRequest("노트", body2, listOf("JPA"))) })
        assertThat(tick(w)).isTrue()
        assertThat(quizRows(id).single()["status"]).isEqualTo("READY")
        assertThat(quizRows(id).single()["source_hash"]).isEqualTo(NoteService.sha256(body1))
        assertThat(quizView(id)["quiz"]["stale"].asBoolean()).isTrue()
    }

    @Test
    fun `실행 중 노트가 지워지면 예외 없이 끝난다`() {
        val id = create()
        assertThat(requestQuiz(id).status).isEqualTo(202)
        assertThat(tick(worker(clientDuring { notes.delete(id) }))).isTrue()
        assertThat(jdbc.queryForObject("select count(*) from quiz", Int::class.java)).isZero()
    }

    @Test
    fun `처리기가 예외로 끝나면 GENERATING 으로 남지 않고 FAILED(AI_TEMPORARY), 이전 퀴즈는 유지`() {
        val (id, oldQuiz) = readyQuiz()
        assertThat(requestQuiz(id, regenerate = true).status).isEqualTo(202)
        assertThat(tick(worker(clientDuring { throw IllegalStateException("boom") }))).isTrue()
        val view = quizView(id)
        assertThat(view["quiz"]["id"].asLong()).isEqualTo(oldQuiz)
        assertThat(view["quizGeneration"]["status"].asText()).isEqualTo("FAILED")
        assertThat(view["quizGeneration"]["failReason"].asText()).isEqualTo("AI_TEMPORARY")
        assertThat(quizJobs(id).last()["last_error"]).isEqualTo("INTERNAL")
    }

    // ------------------------------------------------------------------ 검증: 형식 재시도·근거 재요청

    @Test
    fun `형식 실패는 같은 요청을 1회 다시 하고 통과하면 READY`() {
        for (mode in listOf(Mode.QUIZ_BAD_FORMAT, Mode.INVALID_OUTPUT)) {
            val id = create()
            requestQuiz(id)
            fake.reset()
            fake.failNext(mode)
            assertThat(tick()).isTrue()
            assertThat(fake.calls).`as`(mode.name).isEqualTo(2)
            assertThat(quizRows(id).single()["status"]).`as`(mode.name).isEqualTo("READY")
        }
        assertThat(usageRow().first).isEqualTo(4) // 재시도도 한 번씩 센다
    }

    @Test
    fun `형식 실패가 두 번이면 FAILED(AI_INVALID_OUTPUT)`() {
        val id = create()
        requestQuiz(id)
        fake.failNext(Mode.QUIZ_BAD_FORMAT, Mode.INVALID_OUTPUT)
        assertThat(tick()).isTrue()
        assertThat(fake.calls).isEqualTo(2)
        val gen = quizView(id)["quizGeneration"]
        assertThat(gen["status"].asText()).isEqualTo("FAILED")
        assertThat(gen["failReason"].asText()).isEqualTo("AI_INVALID_OUTPUT")
        assertThat(quizView(id)["quiz"].isNull).isTrue()
        assertThat(usageRow().first).isEqualTo(2)
    }

    @Test
    fun `근거 실패 문항만 1회 재요청하고 통과하면 READY - 통과 문항은 그대로 유지`() {
        val id = create()
        requestQuiz(id)
        fake.badEvidenceNext(1)
        assertThat(tick()).isTrue()
        assertThat(fake.calls).isEqualTo(2)
        val quizId = quizRows(id).single()["id"] as Long
        assertThat(quizRows(id).single()["status"]).isEqualTo("READY")
        val qs = storedQuestions(quizId)
        assertThat(qs).hasSize(3)
        assertThat(qs.map { it.evidence }).allSatisfy { assertThat(PlainText.normalize(body1)).contains(it) }
        assertThat(usageRow().first).isEqualTo(2)
    }

    @Test
    fun `근거 재요청 뒤에도 근거가 틀리면 FAILED(AI_INVALID_OUTPUT)`() {
        val id = create()
        requestQuiz(id)
        fake.failNext(Mode.QUIZ_BAD_EVIDENCE, Mode.QUIZ_BAD_EVIDENCE)
        assertThat(tick()).isTrue()
        assertThat(fake.calls).isEqualTo(2)
        assertThat(quizRows(id).single()["status"]).isEqualTo("FAILED")
        assertThat(quizRows(id).single()["fail_reason"]).isEqualTo("AI_INVALID_OUTPUT")
    }

    @Test
    fun `형식 재시도 결과에 근거 실패가 있으면 근거 재요청까지 한다(논리 호출 3번)`() {
        val id = create()
        requestQuiz(id)
        fake.failNext(Mode.QUIZ_BAD_FORMAT)
        fake.badEvidenceNext(0, 2)
        assertThat(tick()).isTrue()
        assertThat(fake.calls).isEqualTo(3)
        assertThat(quizRows(id).single()["status"]).isEqualTo("READY")
    }

    @Test
    fun `근거 재요청이 일어난 퀴즈도 저장된 문항 i 의 answerIndex 는 같은 문항 i 의 정답이고 GET 순서와 같다`() {
        // 문항마다 정답 위치가 다르고, 질문에 정답 보기를 적어 둔다. 처음 응답의 1번 문항만 근거가 틀린다.
        // 재요청 결과 = keep(0번, 2번) + 새 문항 → 통과 문항이 앞으로 와 순서가 바뀐다.
        fun q(
            answer: String,
            at: Int,
            evidence: String,
        ): Question {
            val others = listOf("오답 가 $answer", "오답 나 $answer", "오답 다 $answer").toMutableList()
            val options = others.apply { add(at, answer) }
            return Question("정답은 [$answer]", options, at, "해설 $answer", evidence)
        }
        val first = listOf(q("알파", 2, s1), q("베타", 1, "노트에 없는 지어낸 근거 문장입니다. 스무 자를 넘깁니다."), q("감마", 3, s3))
        val fresh = q("델타", 0, s2)
        val keeps = mutableListOf<List<Question>>()
        val client =
            object : AiClient {
                override fun summarize(body: String): AiResult<SummaryOutput> = error("not used")

                override fun generateQuiz(
                    body: String,
                    count: Int,
                    keep: List<Question>,
                    model: String?,
                ): AiResult<QuizOutput> {
                    keeps += keep
                    return AiResult.Success(QuizOutput(if (keep.isEmpty()) first else keep + fresh))
                }
            }
        val id = create()
        requestQuiz(id)
        assertThat(tick(worker(client))).isTrue()

        assertThat(keeps).hasSize(2)
        assertThat(keeps[1]).containsExactly(first[0], first[2]) // 통과 문항을 원래 순서로 keep
        val quizId = quizRows(id).single()["id"] as Long
        val stored = storedQuestions(quizId)
        assertThat(stored.map { it.question }).containsExactly("정답은 [알파]", "정답은 [감마]", "정답은 [델타]")
        stored.forEach { s ->
            val answer = s.question.substringAfter('[').substringBefore(']')
            assertThat(s.options[s.answerIndex]).`as`(s.question).isEqualTo(answer)
        }
        assertThat(stored.map { it.answerIndex }).containsExactly(2, 3, 0)

        // 화면(GET)도 저장 순서 그대로 index 0..n-1 → 채점(B7)은 같은 i 의 answerIndex 를 쓴다
        val shown = quizView(id)["quiz"]["questions"]
        stored.forEachIndexed { i, s ->
            assertThat(shown[i]["index"].asInt()).isEqualTo(i)
            assertThat(shown[i]["question"].asText()).isEqualTo(s.question)
            assertThat(shown[i]["options"].map { it.asText() }).isEqualTo(s.options)
        }
    }

    // ------------------------------------------------------------------ 상한·429·예비 모델

    @Test
    fun `하루 상한이면 POST 는 429 DAILY 이고 퀴즈·생성 상태는 그대로`() {
        val (id, oldQuiz) = readyQuiz()
        jdbc.update("update ai_usage_day set calls = ? where usage_date = ?", props.dailyLimit, Date.valueOf(today))
        val err = error(requestQuiz(id, regenerate = true), 429, "AI_LIMIT_REACHED")
        assertThat(err["meta"]["reason"].asText()).isEqualTo("DAILY")
        assertThat(err["meta"]["resetAt"].asText()).isEqualTo("2026-12-08T08:00:00Z")
        assertThat(quizRows(id)).hasSize(1)
        assertThat(quizJobs(id)).hasSize(1)
        assertThat(usageRow()).isEqualTo(props.dailyLimit to 0) // 재생성 횟수도 줄지 않음
        val view = quizView(id)
        assertThat(view["quiz"]["id"].asLong()).isEqualTo(oldQuiz)
        assertThat(view["quizGeneration"]["status"].asText()).isEqualTo("IDLE")

        // 처음 생성도 막힌다
        val other = create()
        error(requestQuiz(other), 429, "AI_LIMIT_REACHED")
        assertThat(quizRows(other)).isEmpty()
    }

    @Test
    fun `재생성 상한이면 다시 만들기는 429 REGEN 이고 퀴즈·생성 상태는 그대로`() {
        val (id, oldQuiz) = readyQuiz()
        jdbc.update("update ai_usage_day set regens = ? where usage_date = ?", props.dailyRegenLimit, Date.valueOf(today))
        val err = error(requestQuiz(id, regenerate = true), 429, "AI_LIMIT_REACHED")
        assertThat(err["meta"]["reason"].asText()).isEqualTo("REGEN")
        assertThat(quizRows(id)).hasSize(1)
        assertThat(usageRow().second).isEqualTo(props.dailyRegenLimit)
        assertThat(quizView(id)["quiz"]["id"].asLong()).isEqualTo(oldQuiz)
        assertThat(quizView(id)["quizGeneration"]["status"].asText()).isEqualTo("IDLE")
        // 현재 퀴즈를 그대로 받는 요청은 상한과 상관없다
        assertThat(requestQuiz(id).status).isEqualTo(200)
    }

    @Test
    fun `실행 시점에 하루 상한이면 호출 없이 LIMITED, 이전 퀴즈는 유지`() {
        val (id, oldQuiz) = readyQuiz()
        assertThat(requestQuiz(id, regenerate = true).status).isEqualTo(202)
        jdbc.update("update ai_usage_day set calls = ? where usage_date = ?", props.dailyLimit, Date.valueOf(today))
        assertThat(tick()).isTrue()
        assertThat(fake.calls).isZero()
        val view = quizView(id)
        assertThat(view["quiz"]["id"].asLong()).isEqualTo(oldQuiz)
        assertThat(view["quizGeneration"]["status"].asText()).isEqualTo("LIMITED")
        assertThat(view["quizGeneration"]["failReason"].asText()).isEqualTo("AI_LIMIT_REACHED")
        assertThat(usageRow().first).isEqualTo(props.dailyLimit)
    }

    @Test
    fun `예비 모델이 없으면 퀴즈 모델 429 두 번에 LIMITED 이고 모델이 막혀 다음 요청은 429 PROVIDER`() {
        assertThat(props.quizFallback).isNull()
        val id = create()
        requestQuiz(id)
        fake.failNext(Mode.RATE_LIMITED, Mode.RATE_LIMITED)
        assertThat(tick()).isTrue()
        assertThat(fake.quizModels).containsExactly(props.quizModel, props.quizModel)
        assertThat(quizView(id)["quizGeneration"]["status"].asText()).isEqualTo("LIMITED")
        assertThat(usage.usage().quizBlocked).isTrue()
        assertThat(error(requestQuiz(id, regenerate = true), 429, "AI_LIMIT_REACHED")["meta"]["reason"].asText()).isEqualTo("PROVIDER")
    }

    @Test
    fun `예비 모델이 있으면 퀴즈 모델 429(재시도 뒤) 에서 예비 모델로 한 번 바꿔 READY`() {
        val p = props.copy(quizFallbackModel = "fallback-quiz-model")
        val id = create()
        requestQuiz(id)
        fake.failNext(Mode.RATE_LIMITED, Mode.RATE_LIMITED)
        assertThat(tick(worker(p = p))).isTrue()
        assertThat(fake.quizModels).containsExactly(props.quizModel, props.quizModel, "fallback-quiz-model")
        assertThat(quizRows(id).single()["status"]).isEqualTo("READY")
        assertThat(usageRow().first).isEqualTo(3)
        // 이후 호출(형식 재시도 등)은 예비 모델로만
        val id2 = create()
        assertThat(error(requestQuiz(id2), 429, "AI_LIMIT_REACHED")["meta"]["reason"].asText()).isEqualTo("PROVIDER") // 예비 없는 설정
        assertThat(requestWith(p, id2).first).isTrue() // 예비 모델이 살아 있으면 요청 통과
        fake.quizModels.clear()
        fake.failNext(Mode.QUIZ_BAD_FORMAT)
        assertThat(tick(worker(p = p))).isTrue()
        assertThat(fake.quizModels).containsExactly("fallback-quiz-model", "fallback-quiz-model") // 퀴즈 모델은 막혀 바로 예비로
        assertThat(quizRows(id2).single()["status"]).isEqualTo("READY")
    }

    @Test
    fun `예비 모델도 429 면 LIMITED, 둘 다 막혀야 quizBlocked`() {
        val p = props.copy(quizFallbackModel = "fallback-quiz-model")
        val usageWithFallback = usageWith(p)
        val id = create()
        requestQuiz(id)
        fake.failNext(Mode.RATE_LIMITED, Mode.RATE_LIMITED)
        assertThat(tick(worker(p = p))).isTrue()
        assertThat(usageWithFallback.usage().quizBlocked).isFalse() // 퀴즈 모델만 막힘 → 예비가 살아 있음
        assertThat(usage.usage().quizBlocked).isTrue() // 예비 모델이 없는 설정에서는 막힘
        usageWithFallback.checkAvailable(p.quizModels) // 통과

        val id2 = create()
        assertThat(requestWith(p, id2).first).isTrue()
        fake.failNext(Mode.RATE_LIMITED, Mode.RATE_LIMITED)
        assertThat(tick(worker(p = p))).isTrue()
        assertThat(fake.quizModels.takeLast(2)).containsExactly("fallback-quiz-model", "fallback-quiz-model")
        assertThat(quizView(id2)["quizGeneration"]["status"].asText()).isEqualTo("LIMITED")
        assertThat(usageWithFallback.usage().quizBlocked).isTrue()
        assertThat(usageWithFallback.usage().summaryBlocked).isFalse()
    }

    @Test
    fun `퀴즈 1건 최대 호출 수 - 예비 모델 없이 6, 있으면 8 (모두 예약해 센다)`() {
        val id = create()
        requestQuiz(id)
        fake.failNext(Mode.TEMPORARY, Mode.QUIZ_BAD_FORMAT, Mode.TEMPORARY, Mode.QUIZ_BAD_EVIDENCE, Mode.TEMPORARY, Mode.QUIZ_BAD_EVIDENCE)
        assertThat(tick()).isTrue()
        assertThat(fake.calls).isEqualTo(6)
        assertThat(usageRow().first).isEqualTo(6)
        assertThat(quizRows(id).single()["fail_reason"]).isEqualTo("AI_INVALID_OUTPUT")

        val p = props.copy(quizFallbackModel = "fallback-quiz-model")
        val id2 = create()
        requestQuiz(id2)
        fake.reset()
        fake.failNext(
            Mode.RATE_LIMITED, Mode.RATE_LIMITED, // 퀴즈 모델: 429 → 백오프 재시도 → 429(차단)
            Mode.TEMPORARY, Mode.QUIZ_BAD_FORMAT, // 예비 모델: 처음
            Mode.TEMPORARY, Mode.QUIZ_BAD_EVIDENCE, // 형식 재시도
            Mode.TEMPORARY, Mode.QUIZ_BAD_EVIDENCE, // 근거 재요청
        )
        assertThat(tick(worker(p = p))).isTrue()
        assertThat(fake.calls).isEqualTo(8)
        assertThat(usageRow().first).isEqualTo(14)
        assertThat(quizRows(id2).single()["fail_reason"]).isEqualTo("AI_INVALID_OUTPUT")
    }

    private fun clientDuring(during: () -> Unit) =
        object : AiClient {
            override fun summarize(body: String): AiResult<SummaryOutput> = error("not used")

            override fun generateQuiz(
                body: String,
                count: Int,
                keep: List<Question>,
                model: String?,
            ): AiResult<QuizOutput> {
                during()
                return fake.generateQuiz(body, count, keep, model)
            }
        }
}
