package com.studynote.summary

import com.studynote.ai.AiCallGate
import com.studynote.ai.AiClient
import com.studynote.ai.AiJob
import com.studynote.ai.AiJobHandler
import com.studynote.ai.AiJobOutcome
import com.studynote.ai.AiJobType
import com.studynote.ai.AiProperties
import com.studynote.ai.AiResult
import com.studynote.ai.FailReason
import com.studynote.ai.GateResult
import com.studynote.ai.SummaryOutput
import com.studynote.note.NoteService
import org.springframework.stereotype.Component
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate

/**
 * SUMMARY 작업 처리기(ARCH §4, F5).
 * 1. **실행 시점의** 노트 본문과 해시를 읽는다(그사이 지워졌으면 할 일 없음).
 * 2. `gate.call(요약 모델)`로 요약을 만든다(예약·간격·429/503 백오프 재시도는 게이트).
 * 3. 형식 검증: 줄 3~5개, 빈 줄 없음. 응답 해석 실패·형식 실패면 같은 요청을 1회 다시 한다(이 호출도 예약해 센다).
 *    그래도 실패면 FAILED(AI_INVALID_OUTPUT).
 * 4. 결과 쓰기 규칙: 한 트랜잭션에서 노트 본문 해시를 잠그고(FOR SHARE) 1의 해시와 같을 때만 DONE·FAILED·LIMITED 를 쓴다.
 *    다르면(실행 중 본문이 또 바뀜) 결과를 버리고 PENDING 그대로 — 본문 변경 때 넣은 대기 작업이 최신 본문으로 다시 만든다.
 */
@Component
class SummaryHandler(
    private val notes: NoteService,
    private val summaries: SummaryService,
    private val client: AiClient,
    private val props: AiProperties,
    txManager: PlatformTransactionManager,
) : AiJobHandler {
    private val tx = TransactionTemplate(txManager)

    override val type = AiJobType.SUMMARY

    override fun run(
        job: AiJob,
        gate: AiCallGate,
    ): AiJobOutcome {
        val note = notes.content(job.noteId) ?: return AiJobOutcome.Done
        var result = summarize(gate, note.body)
        if (result.isFormatFailure()) result = summarize(gate, note.body)

        val reason = result.failReason
        val lines = ((result as? GateResult.Called)?.result as? AiResult.Success)?.value?.lines
        val status =
            when (reason) {
                null -> SummaryStatus.DONE
                FailReason.AI_LIMIT_REACHED -> SummaryStatus.LIMITED
                else -> SummaryStatus.FAILED
            }

        val written =
            tx.execute {
                // 본문을 바꾸는 저장이 진행 중이면 그 커밋을 기다린 뒤 새 해시를 본다.
                val current = notes.lockBodyHash(job.noteId)
                if (current != note.bodyHash) return@execute false // 노트 삭제 또는 본문 변경 → 버림
                summaries.writeResult(job.noteId, status, note.bodyHash, lines, reason)
                true
            }!!
        return if (!written || reason == null) AiJobOutcome.Done else AiJobOutcome.Failed(reason)
    }

    override fun onError(job: AiJob) = summaries.failIfStuck(job.noteId)

    /** 게이트를 거쳐 한 번(백오프 재시도 포함) 요약하고 형식을 검증한다. 형식 실패는 InvalidOutput 으로 바꾼다. */
    private fun summarize(
        gate: AiCallGate,
        body: String,
    ): GateResult<SummaryOutput> {
        val result = gate.call(props.summaryModel) { client.summarize(body) }
        if (result !is GateResult.Called) return result
        val success = result.result as? AiResult.Success ?: return result
        val lines = success.value.lines.map { it.trim() }
        return if (lines.size in MIN_LINES..MAX_LINES && lines.none { it.isEmpty() }) {
            GateResult.Called(AiResult.Success(SummaryOutput(lines)))
        } else {
            GateResult.Called(AiResult.InvalidOutput("summary lines=${lines.size}"))
        }
    }

    private fun GateResult<*>.isFormatFailure() = this is GateResult.Called && result is AiResult.InvalidOutput

    companion object {
        const val MIN_LINES = 3
        const val MAX_LINES = 5
    }
}
