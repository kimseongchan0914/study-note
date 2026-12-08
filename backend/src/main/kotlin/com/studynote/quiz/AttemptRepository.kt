package com.studynote.quiz

import com.fasterxml.jackson.core.type.TypeReference
import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.ai.Question
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Repository
import java.sql.Timestamp
import java.time.Instant

/** 채점에 쓰는 퀴즈 한 행: 노트 id·상태·저장된 문항(READY 일 때만) */
data class GradableQuiz(
    val id: Long,
    val noteId: Long,
    val status: QuizStatus,
    val questions: List<Question>?,
)

/** quiz_attempt 한 행 + 그 퀴즈의 노트 id·문항(결과 화면용) */
data class AttemptRow(
    val id: Long,
    val quizId: Long,
    val noteId: Long,
    val answers: List<Int>,
    val score: Int,
    val total: Int,
    val createdAt: Instant,
    val questions: List<Question>,
)

/**
 * quiz_attempt 테이블(ARCH §3). quiz 와 같은 이유(jsonb)로 SQL 로 다룬다.
 * 최신 시도 조회(노트 상세 lastAttempt·목록 lastScore)는 [QuizReadRepository.findLastAttempts].
 */
@Repository
class AttemptRepository(
    private val jdbc: NamedParameterJdbcTemplate,
    private val mapper: ObjectMapper,
) {
    /**
     * 제출 대상 퀴즈를 읽는다. `FOR SHARE` 로 잡아 시도를 넣는 동안 노트 삭제(cascade)로 퀴즈가 사라지지 않게 한다
     * (퀴즈 행은 바꾸지 않는다 — 시도는 퀴즈를 바꾸지 않음). 없으면 null.
     */
    fun findQuizForAttempt(quizId: Long): GradableQuiz? =
        jdbc
            .query(
                "select id, note_id, status, questions from quiz where id = :id for share",
                mapOf("id" to quizId),
            ) { rs, _ ->
                GradableQuiz(
                    id = rs.getLong("id"),
                    noteId = rs.getLong("note_id"),
                    status = QuizStatus.valueOf(rs.getString("status")),
                    questions = rs.getString("questions")?.let { mapper.readValue(it, QUESTIONS) },
                )
            }.firstOrNull()

    fun insert(
        quizId: Long,
        answers: List<Int>,
        score: Int,
        total: Int,
        now: Instant,
    ): Long =
        jdbc.queryForObject(
            """
            insert into quiz_attempt(quiz_id, answers, score, total, created_at)
            values (:quizId, cast(:answers as jsonb), :score, :total, :now)
            returning id
            """,
            mapOf(
                "quizId" to quizId,
                "answers" to mapper.writeValueAsString(answers),
                "score" to score,
                "total" to total,
                "now" to Timestamp.from(now),
            ),
            Long::class.java,
        )!!

    /** 시도 하나와 그 퀴즈(노트 id·문항). 없으면 null. */
    fun find(id: Long): AttemptRow? =
        jdbc
            .query(
                """
                select a.id, a.quiz_id, q.note_id, a.answers, a.score, a.total, a.created_at, q.questions
                  from quiz_attempt a
                  join quiz q on q.id = a.quiz_id
                 where a.id = :id
                """,
                mapOf("id" to id),
            ) { rs, _ ->
                AttemptRow(
                    id = rs.getLong("id"),
                    quizId = rs.getLong("quiz_id"),
                    noteId = rs.getLong("note_id"),
                    answers = mapper.readValue(rs.getString("answers"), ANSWERS),
                    score = rs.getInt("score"),
                    total = rs.getInt("total"),
                    createdAt = rs.getTimestamp("created_at").toInstant(),
                    questions = rs.getString("questions")?.let { mapper.readValue(it, QUESTIONS) }.orEmpty(),
                )
            }.firstOrNull()

    companion object {
        private val QUESTIONS = object : TypeReference<List<Question>>() {}
        private val ANSWERS = object : TypeReference<List<Int>>() {}
    }
}
