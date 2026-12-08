package com.studynote.quiz

import com.fasterxml.jackson.core.type.TypeReference
import com.fasterxml.jackson.databind.JsonNode
import com.studynote.ApiTest
import com.studynote.ClockSleeper
import com.studynote.ai.AiCallGate
import com.studynote.ai.AiJobRepository
import com.studynote.ai.AiJobWorker
import com.studynote.ai.AiProperties
import com.studynote.ai.FakeAiClient
import com.studynote.ai.Question
import com.studynote.note.NoteService
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders
import org.springframework.transaction.PlatformTransactionManager
import java.time.Duration
import java.time.Instant

/**
 * B7 시도 제출·채점(F7): POST /api/quizzes/{quizId}/attempts, GET /api/attempts/{id}, 노트 상세 lastAttempt·목록 lastScore.
 * 퀴즈는 B6 흐름(POST 퀴즈 → 워커 틱, FakeAiClient)으로 만들고, 채점이 **저장된** answerIndex 기준인지 보려고
 * 저장된 문항의 정답 번호를 SQL 로 바꿔 둔다(Fake 는 늘 0 번이 정답).
 */
class AttemptApiTest : ApiTest() {
    @Autowired lateinit var fake: FakeAiClient

    @Autowired lateinit var gate: AiCallGate

    @Autowired lateinit var sleeper: ClockSleeper

    @Autowired lateinit var props: AiProperties

    @Autowired lateinit var notes: NoteService

    @Autowired lateinit var quizzes: QuizService

    @Autowired lateinit var jobs: AiJobRepository

    @Autowired lateinit var txManager: PlatformTransactionManager

    @BeforeEach
    fun clean() {
        jdbc.execute("truncate note, tag, ai_usage_day, ai_model_block restart identity cascade")
        clock.setTo(Instant.parse("2026-12-08T03:00:00Z"))
        fake.reset()
        gate.reset()
        sleeper.sleeps.clear()
    }

    private val body1 =
        "# 영속성\n영속성 컨텍스트는 엔티티를 영구 저장하는 환경이다. " +
            "영속성 컨텍스트는 1차 캐시를 가지고 있어서 같은 엔티티를 다시 조회하지 않는다. " +
            "트랜잭션을 커밋하는 순간 쓰기 지연 저장소의 SQL 을 데이터베이스에 보낸다."

    private fun create(
        body: String = body1,
        title: String = "노트",
    ): Long {
        val res = post("/api/notes", mapOf("title" to title, "body" to body, "tags" to listOf("JPA")))
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(201)
        return res.json()["id"].asLong()
    }

    private fun worker() = AiJobWorker(jobs, gate, notes, clock, txManager, listOf(QuizHandler(notes, quizzes, fake, props)))

    private fun tick(): Boolean {
        clock.advance(Duration.ofMillis(props.minIntervalMs))
        return worker().tick()
    }

    /** 노트에 READY 퀴즈를 하나 만들고(본문 800자 미만 → 3문항) 저장된 정답을 [answerKey]로 바꾼다. 반환: 퀴즈 id */
    private fun readyQuiz(
        noteId: Long,
        regenerate: Boolean = false,
        answerKey: List<Int> = listOf(2, 0, 3),
    ): Long {
        assertThat(post("/api/notes/$noteId/quiz", mapOf("regenerate" to regenerate)).status).isEqualTo(202)
        assertThat(tick()).isTrue()
        val quizId = get("/api/notes/$noteId/quiz").json()["quiz"]["id"].asLong()
        val questions = storedQuestions(quizId).mapIndexed { i, q -> q.copy(answerIndex = answerKey[i]) }
        jdbc.update("update quiz set questions = cast(? as jsonb) where id = ?", mapper.writeValueAsString(questions), quizId)
        return quizId
    }

    private fun storedQuestions(quizId: Long): List<Question> =
        mapper.readValue(
            jdbc.queryForObject("select questions::text from quiz where id = ?", String::class.java, quizId),
            object : TypeReference<List<Question>>() {},
        )

    private fun submit(
        quizId: Long,
        answers: Any?,
    ): MvcResult = post("/api/quizzes/$quizId/attempts", mapOf("answers" to answers))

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

    private fun attemptCount() = jdbc.queryForObject("select count(*) from quiz_attempt", Long::class.java)!!

    private fun quizRow(quizId: Long) =
        jdbc.queryForMap("select status, questions::text as questions, fail_reason, source_hash, created_at, updated_at from quiz where id = ?", quizId)

    // ------------------------------------------------------------------ 채점

    @Test
    fun `정상 채점 - 저장된 answerIndex 기준으로 점수·문항별 내 답·정답·해설·근거를 주고 저장한다`() {
        val noteId = create()
        val quizId = readyQuiz(noteId, answerKey = listOf(2, 0, 3))
        clock.setTo(Instant.parse("2026-12-08T09:00:00Z"))

        val res = submit(quizId, listOf(2, 1, 3))
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(201)
        val r = res.json()
        assertThat(r.fieldNames().asSequence().toList()).containsExactly("id", "quizId", "noteId", "score", "total", "at", "results")
        assertThat(r["quizId"].asLong()).isEqualTo(quizId)
        assertThat(r["noteId"].asLong()).isEqualTo(noteId)
        assertThat(r["score"].asInt()).isEqualTo(2)
        assertThat(r["total"].asInt()).isEqualTo(3)
        assertThat(r["at"].asText()).isEqualTo("2026-12-08T09:00:00Z")

        val stored = storedQuestions(quizId)
        val results = r["results"]
        assertThat(results).hasSize(3)
        assertThat(results[0].fieldNames().asSequence().toList())
            .containsExactly("index", "question", "options", "myAnswer", "correctAnswer", "correct", "explanation", "evidence")
        results.forEachIndexed { i, item ->
            assertThat(item["index"].asInt()).isEqualTo(i)
            assertThat(item["question"].asText()).isEqualTo(stored[i].question)
            assertThat(item["options"].map { it.asText() }).isEqualTo(stored[i].options)
            assertThat(item["correctAnswer"].asInt()).isEqualTo(stored[i].answerIndex)
            assertThat(item["explanation"].asText()).isEqualTo(stored[i].explanation)
            assertThat(item["evidence"].asText()).isEqualTo(stored[i].evidence)
        }
        assertThat(results.map { it["myAnswer"].asInt() }).containsExactly(2, 1, 3)
        assertThat(results.map { it["correct"].asBoolean() }).containsExactly(true, false, true)

        val row = jdbc.queryForMap("select quiz_id, answers::text as answers, score, total from quiz_attempt where id = ?", r["id"].asLong())
        assertThat(row["quiz_id"]).isEqualTo(quizId)
        assertThat(mapper.readTree(row["answers"] as String).map { it.asInt() }).containsExactly(2, 1, 3)
        assertThat(row["score"]).isEqualTo(2)
        assertThat(row["total"]).isEqualTo(3)

        // 결과 화면 새로고침: GET 은 200 이고 제출 응답과 같은 본문
        val again = get("/api/attempts/${r["id"].asLong()}")
        assertThat(again.status).isEqualTo(200)
        assertThat(again.json()).isEqualTo(r)
    }

    @Test
    fun `만점·0점 경계 - 답 번호 0 과 3 도 받는다`() {
        val quizId = readyQuiz(create(), answerKey = listOf(0, 3, 3))
        assertThat(submit(quizId, listOf(0, 3, 3)).json()["score"].asInt()).isEqualTo(3)
        assertThat(submit(quizId, listOf(3, 0, 0)).json()["score"].asInt()).isEqualTo(0)
        assertThat(attemptCount()).isEqualTo(2)
    }

    @Test
    fun `시도는 퀴즈를 바꾸지 않는다 - 퀴즈 행·현재 퀴즈·생성 상태·노트 수정 시각 그대로`() {
        val noteId = create()
        val quizId = readyQuiz(noteId)
        val quizBefore = quizRow(quizId)
        val viewBefore = get("/api/notes/$noteId/quiz").json()
        val noteBefore = get("/api/notes/$noteId").json()
        val quizCount = jdbc.queryForObject("select count(*) from quiz", Long::class.java)

        clock.advance(Duration.ofMinutes(5))
        assertThat(submit(quizId, listOf(2, 0, 3)).status).isEqualTo(201)

        assertThat(quizRow(quizId)).isEqualTo(quizBefore)
        assertThat(jdbc.queryForObject("select count(*) from quiz", Long::class.java)).isEqualTo(quizCount)
        assertThat(get("/api/notes/$noteId/quiz").json()).isEqualTo(viewBefore)
        val noteAfter = get("/api/notes/$noteId").json()
        assertThat(noteAfter["updatedAt"]).isEqualTo(noteBefore["updatedAt"])
        assertThat(noteAfter["quiz"]).isEqualTo(noteBefore["quiz"])
        assertThat(noteAfter["quizGeneration"]).isEqualTo(noteBefore["quizGeneration"])
    }

    // ------------------------------------------------------------------ 400

    @Test
    fun `답 개수가 모자라거나 많으면 400 VALIDATION(fields answers) 이고 저장하지 않는다`() {
        val quizId = readyQuiz(create())
        for (answers in listOf(listOf(0, 0), listOf(0, 0, 0, 0), emptyList<Int>())) {
            val err = error(submit(quizId, answers), 400, "VALIDATION")
            assertThat(err["fields"]["answers"].asText()).`as`(answers.toString()).contains("3")
        }
        assertThat(attemptCount()).isZero()
    }

    @Test
    fun `범위 밖·정수 아닌 답, answers 없음, 본문 없음은 400 VALIDATION 이고 저장하지 않는다`() {
        val quizId = readyQuiz(create())
        val bad =
            listOf<Any?>(
                listOf(0, 0, -1),
                listOf(4, 0, 0),
                listOf(0, null, 0),
                listOf(0, "1", 0),
                listOf(0, 1.5, 0),
                listOf(0, true, 0),
                listOf(0, 0, 10_000_000_000L),
                null,
            )
        for (answers in bad) {
            val err = error(submit(quizId, answers), 400, "VALIDATION")
            assertThat(err["fields"].has("answers")).`as`(answers.toString()).isTrue()
        }
        error(post("/api/quizzes/$quizId/attempts", "{}"), 400, "VALIDATION")
        val noBody = send(MockMvcRequestBuilders.post("/api/quizzes/$quizId/attempts").contentType(MediaType.APPLICATION_JSON), withCsrf = true)
        assertThat(error(noBody, 400, "VALIDATION")["fields"]["answers"].asText()).isEqualTo("필수 항목")
        // JSON 파싱 실패는 fields null
        assertThat(error(post("/api/quizzes/$quizId/attempts", "{\"answers\":"), 400, "VALIDATION")["fields"].isNull).isTrue()
        assertThat(attemptCount()).isZero()
    }

    // ------------------------------------------------------------------ 409·404

    @Test
    fun `READY 가 아닌 퀴즈(GENERATING·FAILED·LIMITED)에 제출하면 409 QUIZ_NOT_READY - 답이 틀려도 409 가 먼저`() {
        val noteId = create()
        assertThat(post("/api/notes/$noteId/quiz", mapOf("regenerate" to false)).status).isEqualTo(202)
        val generating = jdbc.queryForObject("select id from quiz where note_id = ?", Long::class.java, noteId)!!
        error(submit(generating, listOf(0, 0, 0)), 409, "QUIZ_NOT_READY")
        error(submit(generating, listOf(9)), 409, "QUIZ_NOT_READY")

        for (status in listOf("FAILED", "LIMITED")) {
            jdbc.update("update quiz set status = ?, fail_reason = 'AI_TEMPORARY' where id = ?", status, generating)
            error(submit(generating, listOf(0, 0, 0)), 409, "QUIZ_NOT_READY")
        }
        assertThat(attemptCount()).isZero()
    }

    @Test
    fun `없는 퀴즈·시도, 지워진 노트의 퀴즈·시도는 404 NOT_FOUND`() {
        error(submit(999_999, listOf(0, 0, 0)), 404, "NOT_FOUND")
        error(get("/api/attempts/999999"), 404, "NOT_FOUND")

        val noteId = create()
        val quizId = readyQuiz(noteId)
        val attemptId = submit(quizId, listOf(2, 0, 3)).json()["id"].asLong()
        assertThat(delete("/api/notes/$noteId").status).isEqualTo(204)

        error(submit(quizId, listOf(2, 0, 3)), 404, "NOT_FOUND")
        error(get("/api/attempts/$attemptId"), 404, "NOT_FOUND")
        // 숫자가 아닌 id 는 400
        error(get("/api/attempts/abc"), 400, "VALIDATION")
    }

    @Test
    fun `stale 퀴즈와 다시 만들기 이후의 이전 퀴즈에도 제출할 수 있고 결과의 quizId 로 구분된다`() {
        val noteId = create()
        val first = readyQuiz(noteId)
        assertThat(put("/api/notes/$noteId", mapOf("title" to "노트", "body" to "$body1 추가 문장입니다.", "tags" to listOf("JPA"))).status)
            .isEqualTo(200)
        assertThat(get("/api/notes/$noteId/quiz").json()["quiz"]["stale"].asBoolean()).isTrue()
        assertThat(submit(first, listOf(2, 0, 3)).status).isEqualTo(201)

        val second = readyQuiz(noteId, regenerate = true)
        assertThat(get("/api/notes/$noteId/quiz").json()["quiz"]["id"].asLong()).isEqualTo(second)
        val old = submit(first, listOf(2, 0, 0))
        assertThat(old.status).isEqualTo(201)
        assertThat(old.json()["quizId"].asLong()).isEqualTo(first)
        assertThat(old.json()["quizId"].asLong()).isNotEqualTo(second)
    }

    // ------------------------------------------------------------------ 최근 점수

    @Test
    fun `상세 lastAttempt·목록 lastScore 는 그 노트 모든 퀴즈 중 가장 최근 시도`() {
        val a = create(title = "a")
        val b = create(title = "b")
        val c = create(title = "c")
        val aFirst = readyQuiz(a, answerKey = listOf(0, 0, 0))
        val bQuiz = readyQuiz(b, answerKey = listOf(0, 0, 0))

        assertThat(get("/api/notes/$a").json()["lastAttempt"].isNull).isTrue()

        clock.setTo(Instant.parse("2026-12-08T09:00:00Z"))
        submit(aFirst, listOf(0, 0, 0)) // 3/3
        val aSecond = readyQuiz(a, regenerate = true, answerKey = listOf(0, 0, 0))
        clock.setTo(Instant.parse("2026-12-08T10:00:00Z"))
        val latest = submit(aSecond, listOf(0, 1, 1)).json() // 1/3, 새 퀴즈
        clock.setTo(Instant.parse("2026-12-08T09:30:00Z"))
        submit(bQuiz, listOf(1, 1, 0)) // 1/3
        clock.setTo(Instant.parse("2026-12-08T11:00:00Z"))
        val bLatest = submit(bQuiz, listOf(0, 0, 1)).json() // 2/3, 같은 퀴즈 두 번째

        val detailA = get("/api/notes/$a").json()["lastAttempt"]
        assertThat(detailA["id"].asLong()).isEqualTo(latest["id"].asLong())
        assertThat(detailA["score"].asInt()).isEqualTo(1)
        assertThat(detailA["total"].asInt()).isEqualTo(3)
        assertThat(detailA["at"].asText()).isEqualTo("2026-12-08T10:00:00Z")
        assertThat(get("/api/notes/$b").json()["lastAttempt"]["id"].asLong()).isEqualTo(bLatest["id"].asLong())
        assertThat(get("/api/notes/$c").json()["lastAttempt"].isNull).isTrue()

        val items = get("/api/notes").json()["items"].associateBy { it["id"].asLong() }
        assertThat(items.getValue(a)["lastScore"].toString()).isEqualTo("""{"score":1,"total":3}""")
        assertThat(items.getValue(b)["lastScore"].toString()).isEqualTo("""{"score":2,"total":3}""")
        assertThat(items.getValue(c)["lastScore"].isNull).isTrue()
    }

    @Test
    fun `목록 쿼리 수는 시도가 있는 노트 수와 상관없이 같다(N+1 없음)`() {
        fun seed(n: Int) {
            repeat(n) { i ->
                val quizId = readyQuiz(create(title = "n$i"), answerKey = listOf(0, 0, 0))
                submit(quizId, listOf(0, 0, 1))
                submit(quizId, listOf(0, 0, 0))
            }
        }

        seed(2)
        val few = countStatements { assertThat(get("/api/notes?size=50").json()["items"]).hasSize(2) }
        seed(10)
        lateinit var items: JsonNode
        val many = countStatements { items = get("/api/notes?size=50").json()["items"] }
        assertThat(items).hasSize(12)
        assertThat(items.map { it["lastScore"].toString() }).containsOnly("""{"score":3,"total":3}""")
        assertThat(many).isEqualTo(few)
        // 페이지 + 태그 + 요약 상태 + 최신 시도
        assertThat(many).isEqualTo(4)
    }
}
