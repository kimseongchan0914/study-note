package com.studynote.note

import com.fasterxml.jackson.databind.JsonNode
import com.studynote.ApiTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.http.MediaType
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders

class NoteApiTest : ApiTest() {
    @BeforeEach
    fun clean() {
        jdbc.execute("truncate note, tag restart identity cascade")
    }

    private fun note(
        title: String = "JPA 영속성 컨텍스트",
        body: String = "# 영속성 컨텍스트\n엔티티를 **영구 저장**하는 환경.",
        tags: List<String> = listOf("JPA", "Spring"),
    ) = mapOf("title" to title, "body" to body, "tags" to tags)

    private fun create(
        title: String = "JPA 영속성 컨텍스트",
        body: String = "# 영속성 컨텍스트\n엔티티를 **영구 저장**하는 환경.",
        tags: List<String> = listOf("JPA", "Spring"),
    ): JsonNode {
        val res = post("/api/notes", note(title, body, tags))
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(201)
        return res.json()
    }

    private fun JsonNode.texts(): List<String> = map { it.asText() }

    private fun error(
        res: org.springframework.test.web.servlet.MvcResult,
        status: Int,
        code: String,
    ): JsonNode {
        assertThat(res.status).`as`(res.response.contentAsString).isEqualTo(status)
        val err = res.json()["error"]
        assertThat(err["code"].asText()).isEqualTo(code)
        return err
    }

    // ------------------------------------------------------------------ 생성·조회

    @Test
    fun `생성하면 201 과 API_md NoteDetail 모양을 그대로 준다`() {
        val body = "# 영속성 컨텍스트\n엔티티를 **영구 저장**하는 환경."
        val d = create(title = "  JPA 영속성 컨텍스트  ", body = body)

        assertThat(d.fieldNames().asSequence().toList()).containsExactly(
            "id", "title", "body", "tags", "createdAt", "updatedAt",
            "summary", "quiz", "quizGeneration", "lastAttempt", "summaryRegenerated",
        )
        assertThat(d["title"].asText()).isEqualTo("JPA 영속성 컨텍스트")
        assertThat(d["body"].asText()).isEqualTo(body)
        assertThat(d["tags"].texts()).containsExactly("JPA", "Spring")
        assertThat(d["createdAt"].asText()).endsWith("Z")
        assertThat(d["updatedAt"].asText()).isEqualTo(d["createdAt"].asText())

        assertThat(d["summary"]["status"].asText()).isEqualTo("PENDING")
        assertThat(d["summary"]["lines"].isNull).isTrue()
        assertThat(d["summary"]["failReason"].isNull).isTrue()
        assertThat(d["summary"]["updatedAt"].isTextual).isTrue()
        assertThat(d["quiz"].isNull).isTrue()
        assertThat(d["quizGeneration"]["status"].asText()).isEqualTo("IDLE")
        assertThat(d["quizGeneration"]["failReason"].isNull).isTrue()
        assertThat(d["quizGeneration"]["expectedQuestionCount"].asInt()).isEqualTo(3)
        assertThat(d["lastAttempt"].isNull).isTrue()
        assertThat(d["summaryRegenerated"].asBoolean()).isFalse()

        val row = jdbc.queryForMap("select body_hash, preview from note where id = ?", d["id"].asLong())
        assertThat(row["body_hash"]).isEqualTo(NoteService.sha256(body))
        assertThat(NoteService.sha256("abc")).isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        assertThat(row["preview"]).isEqualTo("영속성 컨텍스트 엔티티를 영구 저장하는 환경.")
        assertThat(
            jdbc.queryForObject("select status from summary where note_id = ?", String::class.java, d["id"].asLong()),
        ).isEqualTo("PENDING")
    }

    @Test
    fun `GET 상세는 생성 응답과 같고 summaryRegenerated 는 false`() {
        val created = create()
        val got = get("/api/notes/${created["id"].asLong()}")
        assertThat(got.status).isEqualTo(200)
        assertThat(got.json()).isEqualTo(created)
    }

    @Test
    fun `expectedQuestionCount 는 본문 800자 미만 3, 이상 5`() {
        assertThat(create(body = "a".repeat(799))["quizGeneration"]["expectedQuestionCount"].asInt()).isEqualTo(3)
        assertThat(create(body = "a".repeat(800))["quizGeneration"]["expectedQuestionCount"].asInt()).isEqualTo(5)
    }

    @Test
    fun `없는 노트는 404, 숫자가 아닌 id 는 400`() {
        error(get("/api/notes/999"), 404, "NOT_FOUND")
        error(put("/api/notes/999", note()), 404, "NOT_FOUND")
        error(delete("/api/notes/999"), 404, "NOT_FOUND")
        error(get("/api/notes/abc"), 400, "VALIDATION")
    }

    // ------------------------------------------------------------------ 검증·길이

    @Test
    fun `빈 제목·본문은 400 VALIDATION fields`() {
        val err = error(post("/api/notes", mapOf("title" to "   ", "body" to " \n ", "tags" to emptyList<String>())), 400, "VALIDATION")
        assertThat(err["fields"]["title"].asText()).isEqualTo("필수 항목")
        assertThat(err["fields"]["body"].asText()).isEqualTo("필수 항목")

        val missing = error(post("/api/notes", "{}"), 400, "VALIDATION")
        assertThat(missing["fields"].fieldNames().asSequence().toList()).containsExactly("title", "body")

        error(post("/api/notes", "{not json"), 400, "VALIDATION")
        assertThat(jdbc.queryForObject("select count(*) from note", Long::class.java)).isZero()
    }

    @Test
    fun `제목은 trim 후 1~200자`() {
        assertThat(create(title = " " + "가".repeat(200) + " ")["title"].asText()).hasSize(200)
        val err = error(post("/api/notes", note(title = "가".repeat(201))), 400, "VALIDATION")
        assertThat(err["fields"]["title"].asText()).isEqualTo("200자 이하")
    }

    @Test
    fun `본문 길이는 UTF-16 기준 - 이모지 하나는 2자`() {
        val emoji = "😀" // 😀, UTF-16 길이 2
        val max = emoji.repeat(10_000) // 길이 20000, 코드 포인트 10000
        assertThat(max.length).isEqualTo(20_000)
        create(body = max)

        val err = error(post("/api/notes", note(body = max + "a")), 400, "NOTE_TOO_LONG")
        assertThat(err["meta"]["length"].asInt()).isEqualTo(20_001)
        assertThat(err["meta"]["max"].asInt()).isEqualTo(20_000)
        assertThat(err["fields"].isNull).isTrue()

        val id = create()["id"].asLong()
        error(put("/api/notes/$id", note(body = "a".repeat(20_001))), 400, "NOTE_TOO_LONG")
    }

    @Test
    fun `미리보기는 정규화한 본문 앞 120자이고 서로게이트 쌍을 자르지 않는다`() {
        val id = create(body = "## 제목\n" + "가".repeat(200))["id"].asLong()
        val preview = jdbc.queryForObject("select preview from note where id = ?", String::class.java, id)!!
        assertThat(preview).isEqualTo("제목 " + "가".repeat(117))

        val id2 = create(body = "a".repeat(119) + "😀끝")["id"].asLong()
        assertThat(jdbc.queryForObject("select preview from note where id = ?", String::class.java, id2)).isEqualTo("a".repeat(119))
    }

    @Test
    fun `원본 HTML 은 미리보기에서 정리되고 본문은 원문 그대로 저장된다(렌더링 정화는 프론트)`() {
        val body = "<script>alert('xss')</script>\n<img src=x onerror=\"alert(1)\">안녕 <a href=\"javascript:alert(1)\">링크</a>"
        val d = create(body = body)
        assertThat(d["body"].asText()).isEqualTo(body)

        val list = get("/api/notes").json()
        val preview = list["items"][0]["preview"].asText()
        assertThat(preview).isEqualTo("alert('xss') 안녕 링크")
        assertThat(preview).doesNotContain("<", ">", "onerror", "javascript:")
    }

    // ------------------------------------------------------------------ 태그

    @Test
    fun `태그는 trim·대소문자 무시 중복 제거, 기존 태그가 있으면 기존 표시 이름을 쓴다`() {
        create(tags = listOf("JPA"))
        val d = create(tags = listOf("  jpa ", "Spring", "SPRING", "jPa", "Kotlin"))
        assertThat(d["tags"].texts()).containsExactly("JPA", "Kotlin", "Spring")
        assertThat(jdbc.queryForList("select name from tag order by id", String::class.java))
            .containsExactly("JPA", "Spring", "Kotlin")
    }

    @Test
    fun `태그는 0~10개, 각 1~30자 - 중복 제거 후 10개면 통과`() {
        assertThat(create(tags = emptyList())["tags"]).isEmpty()
        assertThat(post("/api/notes", mapOf("title" to "t", "body" to "b")).json()["tags"]).isEmpty()

        val ten = (1..10).map { "t$it" }
        assertThat(create(tags = ten + "T1")["tags"]).hasSize(10)

        assertThat(error(post("/api/notes", note(tags = ten + "t11")), 400, "VALIDATION")["fields"]["tags"].asText())
            .isEqualTo("10개 이하")
        assertThat(create(tags = listOf("가".repeat(30)))["tags"].texts()).containsExactly("가".repeat(30))
        error(post("/api/notes", note(tags = listOf("가".repeat(31)))), 400, "VALIDATION")
        error(post("/api/notes", note(tags = listOf("ok", "  "))), 400, "VALIDATION")
        error(post("/api/notes", mapOf("title" to "t", "body" to "b", "tags" to listOf(null))), 400, "VALIDATION")
    }

    @Test
    fun `GET tags 는 노트가 있는 태그만 이름순, noteCount 포함`() {
        create(tags = listOf("spring", "JPA"))
        create(tags = listOf("Spring"))
        val orphan = create(tags = listOf("Orphan"))["id"].asLong()
        delete("/api/notes/$orphan")

        val res = get("/api/tags")
        assertThat(res.status).isEqualTo(200)
        assertThat(res.json().toString()).isEqualTo(
            """{"items":[{"name":"JPA","noteCount":1},{"name":"spring","noteCount":2}]}""",
        )
    }

    // ------------------------------------------------------------------ 목록

    @Test
    fun `목록은 최신 수정순이고 페이지 정보를 준다`() {
        val ids = (1..5).map { create(title = "n$it")["id"].asLong() }
        put("/api/notes/${ids[1]}", note(title = "n2 수정"))

        val first = get("/api/notes?page=0&size=2").json()
        assertThat(first["items"].map { it["id"].asLong() }).containsExactly(ids[1], ids[4])
        assertThat(first["page"].asInt()).isEqualTo(0)
        assertThat(first["size"].asInt()).isEqualTo(2)
        assertThat(first["totalItems"].asLong()).isEqualTo(5)
        assertThat(first["hasNext"].asBoolean()).isTrue()

        val last = get("/api/notes?page=2&size=2").json()
        assertThat(last["items"].map { it["id"].asLong() }).containsExactly(ids[0])
        assertThat(last["hasNext"].asBoolean()).isFalse()

        val beyond = get("/api/notes?page=9&size=2").json()
        assertThat(beyond["items"]).isEmpty()
        assertThat(beyond["totalItems"].asLong()).isEqualTo(5)

        val defaults = get("/api/notes").json()
        assertThat(defaults["size"].asInt()).isEqualTo(20)
        assertThat(defaults["items"]).hasSize(5)
    }

    @Test
    fun `목록 항목은 API_md 필드 그대로`() {
        create(title = "제목", body = "# 본문\n내용", tags = listOf("Spring", "JPA"))
        val item = get("/api/notes").json()["items"][0]
        assertThat(item.fieldNames().asSequence().toList())
            .containsExactly("id", "title", "tags", "preview", "updatedAt", "summaryStatus", "lastScore")
        assertThat(item["tags"].texts()).containsExactly("JPA", "Spring")
        assertThat(item["preview"].asText()).isEqualTo("본문 내용")
        assertThat(item["summaryStatus"].asText()).isEqualTo("PENDING")
        assertThat(item["lastScore"].isNull).isTrue()
    }

    @Test
    fun `size 는 1~50, page 는 0 이상 - 범위 밖은 400`() {
        assertThat(get("/api/notes?size=1").status).isEqualTo(200)
        assertThat(get("/api/notes?size=50").status).isEqualTo(200)
        assertThat(error(get("/api/notes?size=0"), 400, "VALIDATION")["fields"]["size"].asText()).isEqualTo("1~50")
        error(get("/api/notes?size=51"), 400, "VALIDATION")
        assertThat(error(get("/api/notes?page=-1"), 400, "VALIDATION")["fields"]["page"].isTextual).isTrue()
        error(get("/api/notes?size=abc"), 400, "VALIDATION")
    }

    @Test
    fun `tag 필터는 대소문자를 무시하고 없는 태그면 빈 목록`() {
        val a = create(tags = listOf("JPA"))["id"].asLong()
        create(tags = listOf("Spring"))
        val c = create(tags = listOf("jpa", "Spring"))["id"].asLong()

        for (q in listOf("jpa", "JPA", " Jpa ")) {
            val res = send(MockMvcRequestBuilders.get("/api/notes").param("tag", q)).json()
            assertThat(res["items"].map { it["id"].asLong() }).`as`(q).containsExactly(c, a)
            assertThat(res["totalItems"].asLong()).isEqualTo(2)
        }
        val none = get("/api/notes?tag=없는태그")
        assertThat(none.status).isEqualTo(200)
        assertThat(none.json()["items"]).isEmpty()
        assertThat(get("/api/notes?tag=").json()["totalItems"].asLong()).isEqualTo(3)
    }

    @Test
    fun `목록의 summaryStatus·lastScore 는 노트별 최신 값`() {
        val a = create(title = "a")["id"].asLong()
        val b = create(title = "b")["id"].asLong()
        jdbc.update("update summary set status = 'DONE', lines = '[\"x\"]'::jsonb where note_id = ?", a)
        val quiz1 = insertQuiz(a)
        val quiz2 = insertQuiz(a)
        insertAttempt(quiz1, 1, 3, "2026-12-07T09:00:00Z")
        insertAttempt(quiz2, 2, 5, "2026-12-07T10:00:00Z")
        insertAttempt(quiz1, 3, 3, "2026-12-07T08:00:00Z")

        val items = get("/api/notes").json()["items"].associateBy { it["id"].asLong() }
        assertThat(items.getValue(a)["summaryStatus"].asText()).isEqualTo("DONE")
        assertThat(items.getValue(a)["lastScore"].toString()).isEqualTo("""{"score":2,"total":5}""")
        assertThat(items.getValue(b)["lastScore"].isNull).isTrue()

        val detail = get("/api/notes/$a").json()
        assertThat(detail["lastAttempt"]["score"].asInt()).isEqualTo(2)
        assertThat(detail["lastAttempt"]["total"].asInt()).isEqualTo(5)
        assertThat(detail["lastAttempt"]["at"].asText()).isEqualTo("2026-12-07T10:00:00Z")
        assertThat(detail["summary"]["lines"].texts()).containsExactly("x")
    }

    @Test
    fun `목록 쿼리 수는 노트 수와 상관없이 같다(N+1 없음)`() {
        fun seed(n: Int) {
            repeat(n) { i ->
                val id = create(title = "n$i", tags = listOf("t$i", "공통", "x$i"))["id"].asLong()
                insertAttempt(insertQuiz(id), 1, 3, "2026-12-07T09:00:00Z")
            }
        }

        seed(2)
        val few = countStatements { assertThat(get("/api/notes?size=50").status).isEqualTo(200) }
        seed(28)
        val many = countStatements { assertThat(get("/api/notes?size=50").json()["items"]).hasSize(30) }
        assertThat(many).isEqualTo(few)
        // 페이지 + 태그 + 요약 상태 + 최신 시도 (한 페이지에 다 들어가면 Spring Data 가 count 를 생략)
        assertThat(many).isEqualTo(4)

        val filtered = countStatements { assertThat(get("/api/notes?tag=공통&size=10").json()["items"]).hasSize(10) }
        // + count(전체 30개라 다음 페이지가 있음)
        assertThat(filtered).isEqualTo(5)
    }

    // ------------------------------------------------------------------ 수정

    @Test
    fun `제목·태그만 바꾸면 요약은 그대로이고 summaryRegenerated 는 false`() {
        val created = create(tags = listOf("A", "B"))
        val id = created["id"].asLong()
        jdbc.update(
            "update summary set status = 'DONE', lines = '[\"한 줄\"]'::jsonb, source_hash = (select body_hash from note where id = ?) where note_id = ?",
            id,
            id,
        )

        val res = put("/api/notes/$id", note(title = "새 제목", body = created["body"].asText(), tags = listOf("b", "C")))
        assertThat(res.status).isEqualTo(200)
        val d = res.json()
        assertThat(d["title"].asText()).isEqualTo("새 제목")
        assertThat(d["tags"].texts()).containsExactly("B", "C")
        assertThat(d["summaryRegenerated"].asBoolean()).isFalse()
        assertThat(d["summary"]["status"].asText()).isEqualTo("DONE")
        assertThat(d["summary"]["lines"].texts()).containsExactly("한 줄")
        assertThat(d["createdAt"]).isEqualTo(created["createdAt"])
        assertThat(d["updatedAt"].asText()).isNotEqualTo(created["updatedAt"].asText())
        assertThat(jdbc.queryForObject("select count(*) from note_tag where note_id = ?", Long::class.java, id)).isEqualTo(2)
    }

    @Test
    fun `본문이 바뀌면 요약을 PENDING 으로 되돌리고 summaryRegenerated 는 true`() {
        val id = create(body = "원래 본문")["id"].asLong()
        jdbc.update(
            "update summary set status = 'FAILED', fail_reason = 'AI_TEMPORARY', lines = null where note_id = ?",
            id,
        )

        val d = put("/api/notes/$id", note(body = "## 바뀐 본문")).json()
        assertThat(d["summaryRegenerated"].asBoolean()).isTrue()
        assertThat(d["summary"]["status"].asText()).isEqualTo("PENDING")
        assertThat(d["summary"]["failReason"].isNull).isTrue()
        assertThat(d["body"].asText()).isEqualTo("## 바뀐 본문")

        val row = jdbc.queryForMap("select body_hash, preview from note where id = ?", id)
        assertThat(row["body_hash"]).isEqualTo(NoteService.sha256("## 바뀐 본문"))
        assertThat(row["preview"]).isEqualTo("바뀐 본문")

        // 다시 GET 하면 summaryRegenerated 는 항상 false
        assertThat(get("/api/notes/$id").json()["summaryRegenerated"].asBoolean()).isFalse()
    }

    @Test
    fun `PUT 은 전체 교체 - tags 를 빼면 태그가 모두 빠진다`() {
        val id = create(tags = listOf("A"))["id"].asLong()
        val d = put("/api/notes/$id", mapOf("title" to "t", "body" to "b")).json()
        assertThat(d["tags"]).isEmpty()
        error(put("/api/notes/$id", mapOf("title" to "", "body" to "b")), 400, "VALIDATION")
    }

    // ------------------------------------------------------------------ 삭제

    @Test
    fun `삭제는 204 이고 요약·퀴즈·시도·작업·note_tag 가 cascade 로 지워진다`() {
        val id = create(tags = listOf("남는태그"))["id"].asLong()
        val quizId = insertQuiz(id)
        insertAttempt(quizId, 1, 3, "2026-12-07T09:00:00Z")
        jdbc.update(
            "insert into ai_job(type, note_id, status, run_after, created_at, updated_at) values ('SUMMARY', ?, 'QUEUED', now(), now(), now())",
            id,
        )

        val res = delete("/api/notes/$id")
        assertThat(res.status).isEqualTo(204)
        assertThat(res.response.contentAsString).isEmpty()

        for (table in listOf("note_tag", "summary", "quiz", "ai_job")) {
            assertThat(jdbc.queryForObject("select count(*) from $table where note_id = ?", Long::class.java, id))
                .`as`(table)
                .isZero()
        }
        assertThat(jdbc.queryForObject("select count(*) from quiz_attempt where quiz_id = ?", Long::class.java, quizId)).isZero()
        assertThat(jdbc.queryForObject("select count(*) from tag", Long::class.java)).isOne()
        error(get("/api/notes/$id"), 404, "NOT_FOUND")
        error(delete("/api/notes/$id"), 404, "NOT_FOUND")
    }

    // ------------------------------------------------------------------ 보안(실제 세션 흐름은 NoteSecurityTest)

    @Test
    fun `csrf 토큰 없이 POST 하면 403 CSRF_INVALID - send 가 토큰을 붙이는 이유`() {
        val res =
            mvc
                .perform(MockMvcRequestBuilders.post("/api/notes").contentType(MediaType.APPLICATION_JSON).content(toJson(note())))
                .andReturn()
        assertThat(res.response.status).isEqualTo(403)
        assertThat(res.response.contentAsString).contains("CSRF_INVALID")
        assertThat(post("/api/notes", note()).status).isEqualTo(201)
    }

    // ------------------------------------------------------------------ helpers

    private fun insertQuiz(noteId: Long): Long =
        jdbc.queryForObject(
            "insert into quiz(note_id, status, created_at, updated_at) values (?, 'READY', now(), now()) returning id",
            Long::class.java,
            noteId,
        )!!

    private fun insertAttempt(
        quizId: Long,
        score: Int,
        total: Int,
        at: String,
    ) {
        jdbc.update(
            "insert into quiz_attempt(quiz_id, answers, score, total, created_at) values (?, '[0]'::jsonb, ?, ?, ?::timestamptz)",
            quizId,
            score,
            total,
            at,
        )
    }
}
