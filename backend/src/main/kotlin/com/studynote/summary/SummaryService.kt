package com.studynote.summary

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * 노트 쪽은 이 서비스만 부른다(ARCH §2 모듈 경계).
 * B3: 요약 행을 PENDING 으로 만드는 것까지. 작업 큐(ai_job) 넣기와 대기 작업 재사용은 B5(#13)에서 [requestFor] 안에 붙인다.
 */
@Service
class SummaryService(
    private val summaries: SummaryRepository,
    private val clock: Clock,
) {
    @Transactional
    fun requestFor(noteId: Long) {
        summaries.upsertPending(noteId, Instant.now(clock).truncatedTo(ChronoUnit.MICROS))
        // TODO(B5 #13): ai_job(SUMMARY) QUEUED 넣기(이미 대기 작업이 있으면 재사용)
    }

    @Transactional(readOnly = true)
    fun find(noteId: Long): SummaryView? = summaries.findById(noteId).map(SummaryView::of).orElse(null)

    /** 노트 id → 요약 상태(목록용, 쿼리 1번). */
    @Transactional(readOnly = true)
    fun statusesByNoteIds(noteIds: Collection<Long>): Map<Long, SummaryStatus> {
        if (noteIds.isEmpty()) return emptyMap()
        return summaries.findStatuses(noteIds).associate { it[0] as Long to it[1] as SummaryStatus }
    }
}

/** API.md §3 NoteDetail.summary */
data class SummaryView(
    val status: SummaryStatus,
    val lines: List<String>?,
    val failReason: String?,
    val updatedAt: Instant,
) {
    companion object {
        fun of(s: Summary) =
            SummaryView(
                status = s.status,
                // lines 는 DONE 일 때만
                lines = if (s.status == SummaryStatus.DONE) s.lines else null,
                failReason = s.failReason,
                updatedAt = s.updatedAt,
            )
    }
}
