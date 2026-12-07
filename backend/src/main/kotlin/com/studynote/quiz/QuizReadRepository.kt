package com.studynote.quiz

import jakarta.persistence.EntityManager
import org.springframework.stereotype.Repository
import java.time.Instant

/**
 * 퀴즈·시도 읽기 전용 조회. 엔티티(Quiz·QuizAttempt)는 B6·B7에서 만든다.
 * "노트의 최근 점수 = 그 노트 모든 퀴즈의 최신 시도"(ARCH §3)를 노트 수와 상관없이 쿼리 1번으로 구한다.
 */
@Repository
class QuizReadRepository(
    private val em: EntityManager,
) {
    fun findLastAttempts(noteIds: Collection<Long>): Map<Long, LastAttempt> {
        if (noteIds.isEmpty()) return emptyMap()
        @Suppress("UNCHECKED_CAST")
        val rows =
            em
                .createNativeQuery(
                    """
                    select distinct on (q.note_id) q.note_id, a.id, a.score, a.total, a.created_at
                    from quiz_attempt a
                    join quiz q on q.id = a.quiz_id
                    where q.note_id in (:noteIds)
                    order by q.note_id, a.created_at desc, a.id desc
                    """.trimIndent(),
                ).setParameter("noteIds", noteIds)
                .resultList as List<Array<Any>>
        return rows.associate { r ->
            (r[0] as Number).toLong() to
                LastAttempt(
                    id = (r[1] as Number).toLong(),
                    score = (r[2] as Number).toInt(),
                    total = (r[3] as Number).toInt(),
                    at = toInstant(r[4]),
                )
        }
    }

    private fun toInstant(v: Any): Instant =
        when (v) {
            is Instant -> v
            is java.time.OffsetDateTime -> v.toInstant()
            is java.sql.Timestamp -> v.toInstant()
            else -> error("unexpected timestamp type ${v.javaClass.name}")
        }
}

/** API.md §3 NoteDetail.lastAttempt */
data class LastAttempt(
    val id: Long,
    val score: Int,
    val total: Int,
    val at: Instant,
)
