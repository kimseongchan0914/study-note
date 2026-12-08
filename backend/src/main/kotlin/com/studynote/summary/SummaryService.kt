package com.studynote.summary

import com.studynote.ai.AiJobQueue
import com.studynote.ai.AiJobType
import com.studynote.ai.AiProperties
import com.studynote.ai.AiUsageService
import com.studynote.ai.FailReason
import com.studynote.common.ApiException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * 노트 쪽은 이 서비스만 부른다(ARCH §2 모듈 경계). AI 작업 큐·사용 상한은 이 서비스가 ai 모듈을 부른다.
 */
@Service
class SummaryService(
    private val summaries: SummaryRepository,
    private val jobs: AiJobQueue,
    private val usage: AiUsageService,
    private val props: AiProperties,
    private val clock: Clock,
) {
    /**
     * 노트 생성·본문 변경 시(노트 저장 트랜잭션 안): 요약을 PENDING 으로 두고 SUMMARY 작업을 넣는다.
     * 같은 노트의 대기 작업이 이미 있으면 그 작업을 재사용한다(연속 저장 시 호출 1회).
     */
    @Transactional
    fun requestFor(noteId: Long) {
        summaries.upsertPending(noteId, now())
        jobs.enqueue(AiJobType.SUMMARY, noteId)
    }

    /**
     * API.md §5 다시 생성. 이미 PENDING 이면 아무것도 세지 않고 그대로 PENDING.
     * 아니면 ① checkAvailable ② reserveRegen(요청 시점) → PENDING + 작업. ①·②에서 막히면 429 이고 요약 상태는 그대로다.
     */
    @Transactional
    fun regenerate(noteId: Long): SummaryStatus {
        val current = summaries.lockStatus(noteId) ?: throw ApiException.notFound("노트를 찾을 수 없습니다.")
        if (current == SummaryStatus.PENDING.name) return SummaryStatus.PENDING
        usage.admit(props.summaryModel, regenerate = true)
        requestFor(noteId)
        return SummaryStatus.PENDING
    }

    /**
     * 요약 결과를 쓴다. 호출하는 쪽이 같은 트랜잭션에서 노트 본문 해시를 잠그고 [sourceHash]와 같음을 확인한 뒤 부른다
     * (ARCH §4 결과 쓰기 규칙). DONE 이면 [lines], 아니면 [failReason].
     */
    @Transactional
    fun writeResult(
        noteId: Long,
        status: SummaryStatus,
        sourceHash: String,
        lines: List<String>? = null,
        failReason: FailReason? = null,
    ) {
        val summary = summaries.findById(noteId).orElse(null) ?: return
        summary.status = status
        summary.lines = if (status == SummaryStatus.DONE) lines else null
        summary.failReason = if (status == SummaryStatus.DONE) null else failReason?.name
        summary.sourceHash = sourceHash
        summary.updatedAt = now()
    }

    /** 처리기가 예외로 끝났을 때: 대기 작업이 따로 없으면 PENDING 으로 남은 요약을 FAILED(AI_TEMPORARY)로 바꿔 폴링이 끝나게 한다. */
    @Transactional
    fun failIfStuck(noteId: Long) {
        if (jobs.hasQueued(AiJobType.SUMMARY, noteId)) return
        val summary = summaries.findById(noteId).orElse(null) ?: return
        if (summary.status != SummaryStatus.PENDING) return
        summary.status = SummaryStatus.FAILED
        summary.failReason = FailReason.AI_TEMPORARY.name
        summary.lines = null
        summary.updatedAt = now()
    }

    @Transactional(readOnly = true)
    fun find(noteId: Long): SummaryView? = summaries.findById(noteId).map(SummaryView::of).orElse(null)

    /** 노트 id → 요약 상태(목록용, 쿼리 1번). */
    @Transactional(readOnly = true)
    fun statusesByNoteIds(noteIds: Collection<Long>): Map<Long, SummaryStatus> {
        if (noteIds.isEmpty()) return emptyMap()
        return summaries.findStatuses(noteIds).associate { it[0] as Long to it[1] as SummaryStatus }
    }

    private fun now(): Instant = Instant.now(clock).truncatedTo(ChronoUnit.MICROS)
}

/** API.md §5 다시 생성 응답 */
data class SummaryRegenerateResponse(
    val status: SummaryStatus,
)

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
