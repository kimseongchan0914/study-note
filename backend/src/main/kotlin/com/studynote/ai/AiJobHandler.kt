package com.studynote.ai

/** 처리기 실행 결과 → ai_job 상태 */
sealed interface AiJobOutcome {
    /** 결과를 썼거나(또는 규칙에 따라 버렸거나) 할 일이 없음 → DONE */
    data object Done : AiJobOutcome

    /** summary/quiz 행에 FAILED·LIMITED 를 썼음 → ai_job FAILED(last_error = reason) */
    data class Failed(
        val reason: FailReason,
    ) : AiJobOutcome
}

/**
 * 작업 종류별 처리기 확장 지점. B5 SummaryHandler(SUMMARY), B6 QuizHandler(QUIZ)가 구현한다.
 * 빈으로 등록된 종류의 작업만 워커가 집는다(처리기가 없는 종류는 QUEUED 로 남는다).
 *
 * 워커가 ①간격 ②집기 ③노트 존재 확인을 마친 뒤 [run]을 부른다. 처리기는
 * - 실행 시점의 노트 본문을 읽고, AI 호출은 반드시 `gate.call(model) { client.… }`로 한다(④ 예약 → ⑤ 호출, 호출마다).
 * - [GateResult.Rejected]면 호출 없이 summary/quiz 를 LIMITED(AI_LIMIT_REACHED)로 쓰고 [AiJobOutcome.Failed]를 준다.
 * - 결과 쓰기 규칙(ARCH §4)을 지키고, 그사이 노트가 지워졌으면 예외 없이 [AiJobOutcome.Done]을 준다.
 */
interface AiJobHandler {
    val type: AiJobType

    fun run(
        job: AiJob,
        gate: AiCallGate,
    ): AiJobOutcome

    /** [run]이 예외로 끝났을 때(워커가 ai_job 을 FAILED(INTERNAL)로 둔 뒤). summary/quiz 가 진행 중으로 남지 않게 정리한다. */
    fun onError(job: AiJob) {}
}
