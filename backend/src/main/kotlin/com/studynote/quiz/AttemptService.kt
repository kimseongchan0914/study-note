package com.studynote.quiz

import com.studynote.ai.Question
import com.studynote.common.ApiException
import com.studynote.common.ErrorCode
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Instant
import java.time.temporal.ChronoUnit

/**
 * 시도 제출·채점(F7, API.md §6). 채점은 퀴즈에 **저장된** 문항의 answerIndex 기준이고, 시도는 퀴즈 행을 바꾸지 않는다.
 * 현재 퀴즈가 아니어도(이전 퀴즈·stale) READY 면 받는다(풀던 중 노트가 바뀌거나 새 퀴즈가 생겨도 결과를 잃지 않게).
 */
@Service
class AttemptService(
    private val attempts: AttemptRepository,
    private val clock: Clock,
) {
    /** 퀴즈 없음 404 → READY 아님 409 QUIZ_NOT_READY → 답 개수·범위 400 VALIDATION(fields.answers) 순서로 확인한다. */
    @Transactional
    fun submit(
        quizId: Long,
        req: AttemptRequest?,
    ): AttemptResult {
        val quiz = attempts.findQuizForAttempt(quizId) ?: throw ApiException.notFound("퀴즈를 찾을 수 없습니다.")
        if (quiz.status != QuizStatus.READY) throw ApiException(ErrorCode.QUIZ_NOT_READY)
        val questions = quiz.questions.orEmpty()
        val answers = validate(req?.answers, questions)

        val score = questions.indices.count { i -> answers[i] == questions[i].answerIndex }
        val now = Instant.now(clock).truncatedTo(ChronoUnit.MICROS)
        val id = attempts.insert(quiz.id, answers, score, questions.size, now)
        return result(id, quiz.id, quiz.noteId, answers, score, questions.size, now, questions)
    }

    @Transactional(readOnly = true)
    fun get(id: Long): AttemptResult {
        val a = attempts.find(id) ?: throw ApiException.notFound("시도를 찾을 수 없습니다.")
        return result(a.id, a.quizId, a.noteId, a.answers, a.score, a.total, a.createdAt, a.questions)
    }

    /**
     * 답은 문항 순서대로 고른 보기 번호(정수 0 ~ 보기 수 - 1), 개수 = 문항 수.
     * JSON 숫자만 받는다(문자열·소수·null 은 범위 오류와 같은 400).
     */
    private fun validate(
        raw: List<Any?>?,
        questions: List<Question>,
    ): List<Int> {
        if (raw == null) throw invalid("필수 항목")
        if (raw.size != questions.size) throw invalid("${questions.size}개(문항 수)여야 함")
        return raw.mapIndexed { i, v ->
            val maxIndex = questions[i].options.size - 1
            (v as? Int)?.takeIf { it in 0..maxIndex } ?: throw invalid("각 답은 0~$maxIndex 정수")
        }
    }

    private fun invalid(message: String) = ApiException(ErrorCode.VALIDATION, fields = mapOf("answers" to message))

    private fun result(
        id: Long,
        quizId: Long,
        noteId: Long,
        answers: List<Int>,
        score: Int,
        total: Int,
        at: Instant,
        questions: List<Question>,
    ) = AttemptResult(
        id = id,
        quizId = quizId,
        noteId = noteId,
        score = score,
        total = total,
        at = at,
        results =
            questions.mapIndexed { i, q ->
                val mine = answers.getOrNull(i)
                AttemptResult.Item(
                    index = i,
                    question = q.question,
                    options = q.options,
                    myAnswer = mine,
                    correctAnswer = q.answerIndex,
                    correct = mine == q.answerIndex,
                    explanation = q.explanation,
                    evidence = q.evidence,
                )
            },
    )
}

/** POST /api/quizzes/{quizId}/attempts 요청. 원소 타입 검사는 [AttemptService]에서 한다(오류를 fields.answers 로 주려고). */
data class AttemptRequest(
    val answers: List<Any?>? = null,
)

/** API.md §6 시도 결과(제출 201 응답 = GET /api/attempts/{id} 응답). 정답·해설·근거는 여기서만 공개한다. */
data class AttemptResult(
    val id: Long,
    val quizId: Long,
    val noteId: Long,
    val score: Int,
    val total: Int,
    val at: Instant,
    val results: List<Item>,
) {
    data class Item(
        val index: Int,
        val question: String,
        val options: List<String>,
        val myAnswer: Int?,
        val correctAnswer: Int,
        val correct: Boolean,
        val explanation: String,
        val evidence: String,
    )
}
