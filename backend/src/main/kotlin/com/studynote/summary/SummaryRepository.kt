package com.studynote.summary

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant

interface SummaryRepository : JpaRepository<Summary, Long> {
    /** 요약 행을 PENDING 으로 만든다(없으면 생성). 이전 결과(lines·failReason·sourceHash)는 지운다. */
    @Modifying(flushAutomatically = true)
    @Query(
        nativeQuery = true,
        value = """
            insert into summary(note_id, status, lines, fail_reason, source_hash, updated_at)
            values (:noteId, 'PENDING', null, null, null, :now)
            on conflict (note_id) do update
               set status = 'PENDING', lines = null, fail_reason = null, source_hash = null, updated_at = :now
        """,
    )
    fun upsertPending(
        @Param("noteId") noteId: Long,
        @Param("now") now: Instant,
    ): Int

    /** 다시 생성 요청: 요약 행을 잠그고 상태를 읽는다(두 번 눌러도 한 번만 센다). 행이 없으면(노트 없음) null. */
    @Query(nativeQuery = true, value = "select status from summary where note_id = :noteId for update")
    fun lockStatus(
        @Param("noteId") noteId: Long,
    ): String?

    @Query("select s.noteId, s.status from Summary s where s.noteId in :noteIds")
    fun findStatuses(
        @Param("noteIds") noteIds: Collection<Long>,
    ): List<Array<Any>>
}
