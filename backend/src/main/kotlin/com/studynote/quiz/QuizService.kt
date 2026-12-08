package com.studynote.quiz

import com.studynote.ai.AiJobQueue
import com.studynote.ai.AiJobType
import com.studynote.ai.AiProperties
import com.studynote.ai.AiUsageService
import com.studynote.ai.FailReason
import com.studynote.ai.Question
import com.studynote.common.ApiException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * 퀴즈(ARCH §3·§4, API.md §6). 노트 쪽(상세 응답)과 퀴즈 API 가 이 서비스만 부른다.
 *
 * - 현재 퀴즈 = 노트의 가장 최근 READY 행. `stale` = 그 행의 source_hash != note.body_hash.
 * - 생성 상태 = 가장 최근 행이 현재 퀴즈보다 새것이고 READY 가 아니면 그 행의 상태(GENERATING·FAILED·LIMITED), 아니면 IDLE.
 *   그래서 다시 만들기가 실패·한도로 끝나도 이전 퀴즈는 계속 풀 수 있다.
 */
@Service
class QuizService(
    private val reads: QuizReadRepository,
    private val quizzes: QuizRepository,
    private val jobs: AiJobQueue,
    private val usage: AiUsageService,
    private val props: AiProperties,
    private val clock: Clock,
) {
    /** 노트 상세의 `quiz`: 현재 퀴즈(최근 READY), 없으면 null. [bodyHash]는 지금 노트 본문 해시. */
    @Transactional(readOnly = true)
    fun currentQuiz(
        noteId: Long,
        bodyHash: String,
    ): QuizRef? = quizzes.latestReady(noteId)?.let { QuizRef(it.id, it.sourceHash != bodyHash, it.questions.orEmpty().size) }

    /** 노트 상세의 `quizGeneration` */
    @Transactional(readOnly = true)
    fun generation(
        noteId: Long,
        body: String,
    ): QuizGenerationView = generation(quizzes.latest(noteId), quizzes.latestReady(noteId), body)

    /** GET /api/notes/{id}/quiz. 노트가 없으면 404. */
    @Transactional(readOnly = true)
    fun view(noteId: Long): QuizView {
        val note = quizzes.noteContent(noteId) ?: throw ApiException.notFound("노트를 찾을 수 없습니다.")
        return view(noteId, note)
    }

    /**
     * POST /api/notes/{id}/quiz (API.md §6, ARCH §4 동시성). 노트 행을 FOR UPDATE 로 잡고 판단하므로 두 번 눌러도 생성은 하나다.
     * - 생성 중(최근 행 GENERATING)이면 아무것도 하지 않는다.
     * - `regenerate=false`이고 현재 퀴즈가 있으면 그대로(AI 호출 없음, stale 이어도).
     * - 그 밖에는 ① checkAvailable(퀴즈 모델·예비 모델) ② 재생성이면 reserveRegen → GENERATING 행 + QUIZ 작업.
     *   ①·②에서 막히면 429 이고 행·작업·상태는 그대로다(같은 트랜잭션).
     * - 같은 노트의 QUIZ 대기 작업이 이미 있으면 ①·② 없이 그 작업을 새 GENERATING 행에 재사용한다(202, 재생성 횟수 안 셈).
     * 반환: (새 생성을 시작했는가, QuizView)
     */
    @Transactional
    fun request(
        noteId: Long,
        regenerate: Boolean,
    ): Pair<Boolean, QuizView> {
        val note = quizzes.lockNote(noteId) ?: throw ApiException.notFound("노트를 찾을 수 없습니다.")
        val latest = quizzes.latest(noteId)
        val generating = latest?.status == QuizStatus.GENERATING
        val hasCurrent = quizzes.latestReady(noteId) != null
        if (generating || (!regenerate && hasCurrent)) return false to view(noteId, note)

        // 같은 노트의 QUIZ 대기 작업이 남아 있으면(예: 재시작 복구로 되돌아온 작업) 그 작업을 새 퀴즈 행에 재사용한다.
        // 그 작업은 넣을 때 이미 사전 확인·재생성 예약을 거쳤으므로 다시 세지 않는다(429 도 내지 않음).
        // 잠가 두므로 이 트랜잭션이 끝날 때까지 워커가 집어 가지 않는다.
        if (jobs.lockQueued(AiJobType.QUIZ, noteId) == null) usage.admit(props.quizModels, regenerate)
        val quizId = quizzes.insertGenerating(noteId, now())
        jobs.enqueueNew(AiJobType.QUIZ, noteId, quizId)
        return true to view(noteId, note)
    }

    /**
     * 처리기 결과 쓰기(ARCH §4 결과 쓰기 규칙): 그 퀴즈 행에만, 아직 GENERATING 일 때만 쓴다.
     * READY 면 [questions]·[sourceHash](실행 시점 본문 해시 — 그사이 본문이 바뀌었으면 stale 로 보인다).
     * 행이 없으면(노트 삭제) 아무것도 하지 않는다. 썼으면 true.
     */
    @Transactional
    fun writeResult(
        quizId: Long,
        status: QuizStatus,
        sourceHash: String,
        questions: List<Question>? = null,
        failReason: FailReason? = null,
    ): Boolean {
        if (quizzes.lockStatus(quizId) != QuizStatus.GENERATING) return false
        val ready = status == QuizStatus.READY
        quizzes.writeResult(
            id = quizId,
            status = status,
            questions = if (ready) questions else null,
            failReason = if (ready) null else failReason?.name,
            sourceHash = sourceHash,
            now = now(),
        )
        return true
    }

    /** 처리기가 예외로 끝났을 때: GENERATING 으로 남은 퀴즈를 FAILED(AI_TEMPORARY)로 바꿔 폴링이 끝나게 한다. */
    @Transactional
    fun failIfStuck(quizId: Long) {
        if (quizzes.lockStatus(quizId) != QuizStatus.GENERATING) return
        quizzes.writeResult(quizId, QuizStatus.FAILED, null, FailReason.AI_TEMPORARY.name, null, now())
    }

    @Transactional(readOnly = true)
    fun lastAttempt(noteId: Long): LastAttempt? = reads.findLastAttempts(listOf(noteId))[noteId]

    /** 노트 id → 최신 시도(목록 lastScore 용, 쿼리 1번). */
    @Transactional(readOnly = true)
    fun lastAttempts(noteIds: Collection<Long>): Map<Long, LastAttempt> = reads.findLastAttempts(noteIds)

    private fun view(
        noteId: Long,
        note: LockedNote,
    ): QuizView {
        val latest = quizzes.latest(noteId)
        val current = quizzes.latestReady(noteId)
        return QuizView(
            noteId = noteId,
            quiz =
                current?.let { q ->
                    QuizView.Current(
                        id = q.id,
                        stale = q.sourceHash != note.bodyHash,
                        // 정답·해설·근거는 빼고 준다(시도 제출 응답에서만 공개).
                        questions = q.questions.orEmpty().mapIndexed { i, it -> QuizView.PublicQuestion(i, it.question, it.options) },
                    )
                },
            quizGeneration = generation(latest, current, note.body),
        )
    }

    private fun generation(
        latest: QuizRow?,
        current: QuizRow?,
        body: String,
    ): QuizGenerationView {
        val expected = expectedQuestionCount(body)
        if (latest == null || latest.status == QuizStatus.READY || (current != null && latest.id <= current.id)) {
            return QuizGenerationView(QuizGenerationStatus.IDLE, null, expected)
        }
        val status =
            when (latest.status) {
                QuizStatus.GENERATING -> QuizGenerationStatus.GENERATING
                QuizStatus.FAILED -> QuizGenerationStatus.FAILED
                QuizStatus.LIMITED -> QuizGenerationStatus.LIMITED
                QuizStatus.READY -> QuizGenerationStatus.IDLE
            }
        return QuizGenerationView(status, latest.failReason, expected)
    }

    private fun now(): Instant = Instant.now(clock).truncatedTo(ChronoUnit.MICROS)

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

/** API.md §6 QuizView: 현재 퀴즈 + 생성 상태. 정답·해설·근거는 없다. */
data class QuizView(
    val noteId: Long,
    val quiz: Current?,
    val quizGeneration: QuizGenerationView,
) {
    data class Current(
        val id: Long,
        val stale: Boolean,
        val questions: List<PublicQuestion>,
    )

    /** 응답용 문항: 정답(answerIndex)·해설·근거 없음 */
    data class PublicQuestion(
        val index: Int,
        val question: String,
        val options: List<String>,
    )
}

/** POST /api/notes/{id}/quiz 요청 */
data class QuizRequest(
    val regenerate: Boolean? = null,
)
