package com.studynote.quiz

import com.fasterxml.jackson.core.type.TypeReference
import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.ai.Question
import org.springframework.jdbc.core.RowMapper
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Repository
import java.sql.Timestamp
import java.time.Instant

enum class QuizStatus { GENERATING, READY, FAILED, LIMITED }

/** quiz 테이블 한 행(ARCH §3). [questions]는 READY 일 때만 있다. */
data class QuizRow(
    val id: Long,
    val noteId: Long,
    val status: QuizStatus,
    val questions: List<Question>?,
    val failReason: String?,
    val sourceHash: String?,
)

/** 퀴즈 요청이 잠근 노트의 본문과 해시 */
data class LockedNote(
    val body: String,
    val bodyHash: String,
)

/**
 * quiz 테이블(ARCH §3·§4). 행 잠금(FOR UPDATE)과 jsonb 를 직접 다루려고 JPA 대신 SQL 로 쓴다.
 * questions jsonb 는 앱의 ObjectMapper(코틀린 모듈)로 읽고 쓴다 — 저장된 배열 순서 = 문항 번호(채점 순서).
 */
@Repository
class QuizRepository(
    private val jdbc: NamedParameterJdbcTemplate,
    private val mapper: ObjectMapper,
) {
    /**
     * 퀴즈 POST(ARCH §4 동시성): 노트 행을 `FOR UPDATE`로 잡고 본문·해시를 읽는다. 같은 노트에 대한 다른 퀴즈 요청은
     * 이 트랜잭션이 끝날 때까지 기다린 뒤 이번에 만든 GENERATING 행을 본다(두 번 눌러도 하나). 노트가 없으면 null.
     */
    fun lockNote(noteId: Long): LockedNote? =
        jdbc
            .query(
                "select body, body_hash from note where id = :id for update",
                mapOf("id" to noteId),
            ) { rs, _ -> LockedNote(rs.getString("body"), rs.getString("body_hash")) }
            .firstOrNull()

    /** 잠그지 않고 읽는 노트 본문·해시(GET 용). 노트가 없으면 null. */
    fun noteContent(noteId: Long): LockedNote? =
        jdbc
            .query(
                "select body, body_hash from note where id = :id",
                mapOf("id" to noteId),
            ) { rs, _ -> LockedNote(rs.getString("body"), rs.getString("body_hash")) }
            .firstOrNull()

    /** 노트의 가장 최근 퀴즈 행(상태 무관) — 생성 상태 계산용 */
    fun latest(noteId: Long): QuizRow? =
        jdbc
            .query(
                "select $COLUMNS from quiz where note_id = :noteId order by id desc limit 1",
                mapOf("noteId" to noteId),
                rowMapper,
            ).firstOrNull()

    /** 노트의 현재 퀴즈 = 가장 최근 READY 행 */
    fun latestReady(noteId: Long): QuizRow? =
        jdbc
            .query(
                "select $COLUMNS from quiz where note_id = :noteId and status = 'READY' order by id desc limit 1",
                mapOf("noteId" to noteId),
                rowMapper,
            ).firstOrNull()

    fun find(id: Long): QuizRow? =
        jdbc.query("select $COLUMNS from quiz where id = :id", mapOf("id" to id), rowMapper).firstOrNull()

    /** 결과 쓰기 직전: 퀴즈 행을 잠그고 상태를 읽는다. 행이 없으면(노트 삭제 cascade) null. */
    fun lockStatus(id: Long): QuizStatus? =
        jdbc
            .queryForList("select status from quiz where id = :id for update", mapOf("id" to id), String::class.java)
            .firstOrNull()
            ?.let(QuizStatus::valueOf)

    fun insertGenerating(
        noteId: Long,
        now: Instant,
    ): Long =
        jdbc.queryForObject(
            """
            insert into quiz(note_id, status, questions, fail_reason, source_hash, created_at, updated_at)
            values (:noteId, 'GENERATING', null, null, null, :now, :now)
            returning id
            """,
            mapOf("noteId" to noteId, "now" to Timestamp.from(now)),
            Long::class.java,
        )!!

    fun writeResult(
        id: Long,
        status: QuizStatus,
        questions: List<Question>?,
        failReason: String?,
        sourceHash: String?,
        now: Instant,
    ): Int =
        jdbc.update(
            """
            update quiz set status = :status, questions = cast(:questions as jsonb), fail_reason = :failReason,
                            source_hash = :sourceHash, updated_at = :now
             where id = :id
            """,
            mapOf(
                "id" to id,
                "status" to status.name,
                "questions" to questions?.let(mapper::writeValueAsString),
                "failReason" to failReason,
                "sourceHash" to sourceHash,
                "now" to Timestamp.from(now),
            ),
        )

    private val rowMapper =
        RowMapper { rs, _ ->
            QuizRow(
                id = rs.getLong("id"),
                noteId = rs.getLong("note_id"),
                status = QuizStatus.valueOf(rs.getString("status")),
                questions = rs.getString("questions")?.let { mapper.readValue(it, QUESTIONS) },
                failReason = rs.getString("fail_reason"),
                sourceHash = rs.getString("source_hash"),
            )
        }

    companion object {
        private const val COLUMNS = "id, note_id, status, questions, fail_reason, source_hash"
        private val QUESTIONS = object : TypeReference<List<Question>>() {}
    }
}
