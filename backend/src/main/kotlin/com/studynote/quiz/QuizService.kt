package com.studynote.quiz

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

/**
 * 노트 화면에 붙는 퀴즈 정보. B3 단계에서는 퀴즈 생성이 없으므로 현재 퀴즈는 항상 null, 생성 상태는 IDLE 이다.
 * 현재 퀴즈(최근 READY)·생성 상태 계산은 B6(#15)에서 [currentQuiz]·[generation] 안을 채운다.
 */
@Service
class QuizService(
    private val reads: QuizReadRepository,
) {
    fun currentQuiz(noteId: Long): QuizRef? = null

    fun generation(
        noteId: Long,
        body: String,
    ): QuizGenerationView = QuizGenerationView(QuizGenerationStatus.IDLE, null, expectedQuestionCount(body))

    @Transactional(readOnly = true)
    fun lastAttempt(noteId: Long): LastAttempt? = reads.findLastAttempts(listOf(noteId))[noteId]

    /** 노트 id → 최신 시도(목록 lastScore 용, 쿼리 1번). */
    @Transactional(readOnly = true)
    fun lastAttempts(noteIds: Collection<Long>): Map<Long, LastAttempt> = reads.findLastAttempts(noteIds)

    companion object {
        const val SHORT_BODY_LIMIT = 800

        /** ARCH §3: 본문 UTF-16 길이 800 미만이면 3문항, 아니면 5문항. */
        fun expectedQuestionCount(body: String): Int = if (body.length < SHORT_BODY_LIMIT) 3 else 5
    }
}

/** API.md §3 NoteDetail.quiz */
data class QuizRef(
    val id: Long,
    val stale: Boolean,
    val questionCount: Int,
)

enum class QuizGenerationStatus { IDLE, GENERATING, FAILED, LIMITED }

/** API.md §3 NoteDetail.quizGeneration */
data class QuizGenerationView(
    val status: QuizGenerationStatus,
    val failReason: String?,
    val expectedQuestionCount: Int,
)
