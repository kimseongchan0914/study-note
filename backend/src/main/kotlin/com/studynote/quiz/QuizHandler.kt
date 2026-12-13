package com.studynote.quiz

import com.studynote.ai.AiCallGate
import com.studynote.ai.AiClient
import com.studynote.ai.AiJob
import com.studynote.ai.AiJobHandler
import com.studynote.ai.AiJobOutcome
import com.studynote.ai.AiJobType
import com.studynote.ai.AiProperties
import com.studynote.ai.FailReason
import com.studynote.note.NoteService
import org.springframework.stereotype.Component

/**
 * QUIZ 작업 처리기(ARCH §4, F6). 작업의 target_id 가 만들 quiz 행(GENERATING)이다.
 * 1. **실행 시점의** 노트 본문과 해시를 읽는다(그사이 지워졌으면 할 일 없음). 문항 수 = 본문 800자 미만 3, 아니면 5.
 * 2. 생성·검증·재시도(형식 재시도 1회, 근거 재요청 1회, 예비 모델 전환)는 [QuizGeneration]이 한다 — 평가셋 실행기와 같은 코드.
 * 3. 결과는 그 퀴즈 행에만, 아직 GENERATING 일 때만 쓴다(READY·FAILED·LIMITED). source_hash = 1의 해시 —
 *    실행 중 본문이 바뀌었으면 READY 로 저장되지만 stale 로 보인다(ARCH §4 결과 쓰기 규칙).
 *
 * 한 작업의 최대 호출(=reserveCall) 수: 논리 호출 최대 3번(처음·형식 재시도·근거 재요청) × 게이트 2번(백오프 재시도) = 6,
 * 예비 모델로 바뀌는 논리 호출 하나에서 +2 → 최대 8.
 */
@Component
class QuizHandler(
    private val notes: NoteService,
    private val quizzes: QuizService,
    private val client: AiClient,
    private val props: AiProperties,
) : AiJobHandler {
    override val type = AiJobType.QUIZ

    override fun run(
        job: AiJob,
        gate: AiCallGate,
    ): AiJobOutcome {
        val quizId = job.targetId ?: return AiJobOutcome.Done
        val note = notes.content(job.noteId) ?: return AiJobOutcome.Done
        val result = QuizGeneration(client, props, gate, note.body).run()
        val reason = result.failReason

        val status =
            when {
                reason == null -> QuizStatus.READY
                reason == FailReason.AI_LIMIT_REACHED -> QuizStatus.LIMITED
                else -> QuizStatus.FAILED
            }
        val written = quizzes.writeResult(quizId, status, note.bodyHash, result.questions, reason)
        return if (!written || reason == null) AiJobOutcome.Done else AiJobOutcome.Failed(reason)
    }

    override fun onError(job: AiJob) {
        job.targetId?.let(quizzes::failIfStuck)
    }
}
