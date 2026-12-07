package com.studynote.note

import com.studynote.quiz.LastAttempt
import com.studynote.quiz.QuizGenerationView
import com.studynote.quiz.QuizRef
import com.studynote.summary.SummaryStatus
import com.studynote.summary.SummaryView
import java.time.Instant

/** POST·PUT 요청(API.md §3). 검증은 [NoteInput.from]에서 한다(오류 형식·순서를 한곳에서 정하려고). */
data class NoteRequest(
    val title: String? = null,
    val body: String? = null,
    val tags: List<String?>? = null,
)

/** API.md §3 NoteDetail */
data class NoteDetail(
    val id: Long,
    val title: String,
    val body: String,
    val tags: List<String>,
    val createdAt: Instant,
    val updatedAt: Instant,
    val summary: SummaryView,
    val quiz: QuizRef?,
    val quizGeneration: QuizGenerationView,
    val lastAttempt: LastAttempt?,
    val summaryRegenerated: Boolean,
)

/** API.md §3 목록 항목 */
data class NoteListItem(
    val id: Long,
    val title: String,
    val tags: List<String>,
    val preview: String,
    val updatedAt: Instant,
    val summaryStatus: SummaryStatus,
    val lastScore: LastScore?,
)

data class LastScore(
    val score: Int,
    val total: Int,
)

data class NotePage(
    val items: List<NoteListItem>,
    val page: Int,
    val size: Int,
    val totalItems: Long,
    val hasNext: Boolean,
)
