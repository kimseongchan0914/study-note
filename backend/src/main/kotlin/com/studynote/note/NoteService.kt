package com.studynote.note

import com.studynote.common.ApiException
import com.studynote.common.PlainText
import com.studynote.quiz.QuizService
import com.studynote.summary.SummaryService
import com.studynote.summary.SummaryStatus
import com.studynote.summary.SummaryView
import com.studynote.tag.TagService
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.security.MessageDigest
import java.time.Clock
import java.time.Instant
import java.time.temporal.ChronoUnit

@Service
class NoteService(
    private val notes: NoteRepository,
    private val tagService: TagService,
    private val summaryService: SummaryService,
    private val quizService: QuizService,
    private val props: NoteProperties,
    private val clock: Clock,
) {
    /**
     * 최신 수정순 목록. 노트 수와 상관없이 쿼리 수가 고정된다:
     * 페이지(+필요하면 count) → 태그 이름 → 요약 상태 → 최신 시도, 각 1번.
     */
    @Transactional(readOnly = true)
    fun list(
        tag: String?,
        page: Int,
        size: Int,
    ): NotePage {
        val pageable = PageRequest.of(page, size, Sort.by(Sort.Order.desc("updatedAt"), Sort.Order.desc("id")))
        val filter = tag?.trim()?.takeIf { it.isNotEmpty() }
        val rows = if (filter == null) notes.findRows(pageable) else notes.findRowsByTag(filter, pageable)

        val ids = rows.content.map { it.id }
        val tags = tagService.namesByNoteIds(ids)
        val statuses = summaryService.statusesByNoteIds(ids)
        val attempts = quizService.lastAttempts(ids)

        val items =
            rows.content.map { r ->
                NoteListItem(
                    id = r.id,
                    title = r.title,
                    tags = tags[r.id].orEmpty(),
                    preview = r.preview,
                    updatedAt = r.updatedAt,
                    summaryStatus = statuses[r.id] ?: SummaryStatus.PENDING,
                    lastScore = attempts[r.id]?.let { LastScore(it.score, it.total) },
                )
            }
        return NotePage(items, page, size, rows.totalElements, rows.hasNext())
    }

    @Transactional(readOnly = true)
    fun get(id: Long): NoteDetail = detail(load(id), summaryRegenerated = false)

    @Transactional
    fun create(req: NoteRequest): NoteDetail {
        val input = NoteInput.from(req, props.bodyMax)
        val now = now()
        val note =
            Note(
                title = input.title,
                body = input.body,
                bodyHash = sha256(input.body),
                preview = preview(input.body),
                createdAt = now,
                updatedAt = now,
            )
        note.tags.addAll(tagService.resolve(input.tags))
        notes.save(note)
        summaryService.requestFor(note.id!!)
        // 새 노트의 요약은 "다시" 만드는 것이 아니므로 summaryRegenerated=false (API.md: 본문이 바뀌어 다시 만들기 시작했을 때만 true)
        return detail(note, summaryRegenerated = false)
    }

    /** 전체 교체. 본문 해시가 바뀐 경우에만 요약을 PENDING 으로 되돌린다(제목·태그만 바뀌면 그대로). */
    @Transactional
    fun update(
        id: Long,
        req: NoteRequest,
    ): NoteDetail {
        val note = load(id)
        val input = NoteInput.from(req, props.bodyMax)
        val newHash = sha256(input.body)
        val bodyChanged = newHash != note.bodyHash

        note.title = input.title
        note.body = input.body
        note.bodyHash = newHash
        note.preview = preview(input.body)
        note.updatedAt = now()
        note.tags.clear()
        note.tags.addAll(tagService.resolve(input.tags))
        notes.flush()

        if (bodyChanged) summaryService.requestFor(id)
        return detail(note, summaryRegenerated = bodyChanged)
    }

    /** AI 워커가 작업 실행 전에 노트가 아직 있는지 본다(ARCH §4 ③). */
    @Transactional(readOnly = true)
    fun exists(id: Long): Boolean = notes.existsById(id)

    /** AI 처리기: 실행 시점의 본문과 해시. 노트가 없으면 null. */
    @Transactional(readOnly = true)
    fun content(id: Long): NoteContent? = notes.findContent(id)

    /**
     * AI 결과 쓰기 직전(호출하는 쪽 트랜잭션 안에서): 지금 본문 해시를 읽고 그 트랜잭션이 끝날 때까지 본문이 바뀌지 않게 잡는다.
     * 노트가 없으면 null.
     */
    @Transactional
    fun lockBodyHash(id: Long): String? = notes.lockBodyHash(id)

    /** 요약·퀴즈·시도·작업·note_tag 는 DB 의 ON DELETE CASCADE 로 함께 지워진다(태그 자체는 남음). */
    @Transactional
    fun delete(id: Long) {
        if (notes.deleteNoteById(id) == 0) throw ApiException.notFound("노트를 찾을 수 없습니다.")
    }

    private fun load(id: Long): Note = notes.findWithTagsById(id) ?: throw ApiException.notFound("노트를 찾을 수 없습니다.")

    private fun detail(
        note: Note,
        summaryRegenerated: Boolean,
    ): NoteDetail {
        val id = note.id!!
        val summary =
            summaryService.find(id)
                // 요약 행은 노트 생성 때 항상 만들지만, 없더라도 null 대신 PENDING 으로 준다(API.md: summary 는 null 아님)
                ?: SummaryView(SummaryStatus.PENDING, null, null, note.updatedAt)
        return NoteDetail(
            id = id,
            title = note.title,
            body = note.body,
            tags = note.tags.map { it.name }.sortedWith(compareBy<String> { it.lowercase() }.thenBy { it }),
            createdAt = note.createdAt,
            updatedAt = note.updatedAt,
            summary = summary,
            quiz = quizService.currentQuiz(id, note.bodyHash),
            quizGeneration = quizService.generation(id, note.body),
            lastAttempt = quizService.lastAttempt(id),
            summaryRegenerated = summaryRegenerated,
        )
    }

    private fun now(): Instant = Instant.now(clock).truncatedTo(ChronoUnit.MICROS)

    companion object {
        const val PREVIEW_MAX = 120

        fun preview(body: String): String = PlainText.truncate(PlainText.normalize(body), PREVIEW_MAX)

        fun sha256(text: String): String =
            MessageDigest
                .getInstance("SHA-256")
                .digest(text.toByteArray(Charsets.UTF_8))
                .joinToString("") { "%02x".format(it) }
    }
}
