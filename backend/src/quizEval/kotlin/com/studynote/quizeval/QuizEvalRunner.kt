package com.studynote.quizeval

import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.ai.AiCallGate
import com.studynote.ai.AiCallQuota
import com.studynote.ai.AiClient
import com.studynote.ai.AiProperties
import com.studynote.ai.AiResult
import com.studynote.ai.LimitReason
import com.studynote.ai.QuizOutput
import com.studynote.ai.Question
import com.studynote.ai.Reservation
import com.studynote.ai.Sleeper
import com.studynote.ai.SummaryOutput
import com.studynote.quiz.QuizGeneration
import com.studynote.quiz.QuizService
import com.studynote.quiz.QuizValidation
import java.nio.file.Files
import java.nio.file.Path
import java.time.Clock
import java.time.Instant
import java.util.concurrent.atomic.AtomicInteger

/**
 * 평가셋 실행기(#20). 노트 파일마다 앱과 같은 [QuizGeneration](QuizPrompt → AiClient → QuizValidator, 형식 재시도·근거 재요청)을
 * 돌리고 결과를 `report.json`·`report.md`로 쓴다. DB·스프링 컨텍스트 없이 돈다.
 *
 * - 호출은 앱과 같은 [AiCallGate]를 거친다: 직전 호출이 끝난 뒤 [AiProperties.minIntervalMs](실행기는 4초 이상으로 고정) 간격,
 *   429·503·타임아웃 백오프 1회 재시도. 하루 상한(ai_usage_day) 대신 [EvalQuota](메모리: 상한 없음, 429 로 막힌 모델만 거절)를 쓴다.
 *   그래서 모델이 막히면 남은 노트는 호출 없이 AI_LIMIT_REACHED 로 기록된다.
 * - 리포트에는 노트 파일 이름·길이·생성 문항(근거 포함)·결과만 쓰고 키는 어디에도 쓰지 않는다.
 */
class QuizEvalRunner(
    client: AiClient,
    private val props: AiProperties,
    private val clock: Clock,
    sleeper: Sleeper,
    private val mapper: ObjectMapper,
    private val log: (String) -> Unit = ::println,
) {
    private val counting = CountingAiClient(client)
    private val gate = AiCallGate(EvalQuota(), props, clock, sleeper)

    /** [notes]를 순서대로 돌려 [outDir]에 리포트를 쓰고 그 내용을 준다. */
    fun run(
        notes: List<Path>,
        outDir: Path,
    ): EvalReport {
        val results =
            notes.mapIndexed { i, path ->
                log("[${i + 1}/${notes.size}] ${path.fileName}")
                evaluate(path)
            }
        val report = EvalReport.of(Instant.now(clock).toString(), props, results)
        Files.createDirectories(outDir)
        mapper.writerWithDefaultPrettyPrinter().writeValue(outDir.resolve(REPORT_JSON).toFile(), report)
        Files.writeString(outDir.resolve(REPORT_MD), EvalMarkdown.render(report))
        return report
    }

    private fun evaluate(path: Path): NoteResult {
        val body = Files.readString(path)
        val before = counting.calls.get()
        val result = QuizGeneration(counting, props, gate, body).run()
        return NoteResult.of(path.fileName.toString(), body, result, counting.calls.get() - before)
    }

    companion object {
        const val REPORT_JSON = "report.json"
        const val REPORT_MD = "report.md"
    }
}

/** 실행기용 사용량 창구: 상한 없음. 429(재시도 뒤에도)로 막힌 모델은 이번 실행 동안 거절한다(앱의 모델 차단과 같은 효과). */
class EvalQuota : AiCallQuota {
    private val blocked = mutableSetOf<String>()

    override fun reserveCall(model: String): Reservation =
        if (model in blocked) Reservation.Rejected(LimitReason.PROVIDER, Instant.MAX) else Reservation.Granted

    override fun blockModel(model: String) {
        blocked += model
    }
}

/** 실제 제공자 호출 수(게이트의 백오프 재시도 포함)를 센다. */
private class CountingAiClient(
    private val delegate: AiClient,
) : AiClient {
    val calls = AtomicInteger()

    override fun summarize(body: String): AiResult<SummaryOutput> = throw UnsupportedOperationException("evalQuiz 는 퀴즈만")

    override fun generateQuiz(
        body: String,
        count: Int,
        keep: List<Question>,
        model: String?,
    ): AiResult<QuizOutput> {
        calls.incrementAndGet()
        return delegate.generateQuiz(body, count, keep, model)
    }
}

/** 리포트 전체(report.json 그대로) */
data class EvalReport(
    val generatedAt: String,
    val quizModel: String,
    val fallbackModel: String?,
    val minIntervalMs: Long,
    val summary: Summary,
    val notes: List<NoteResult>,
) {
    /**
     * [formatFirstPassed]: 처음 생성(재시도 전)에서 형식 검증을 통과한 노트 수 — README 4장 "형식 첫 통과율"의 분자.
     * [expectedQuestions]: 노트별 기대 문항 수 합. [finalEvidencePassed]: 최종 결과에서 근거 검증을 통과한 문항 수 합.
     * [firstEvidenceChecked]·[firstEvidenceFailed]: 처음 생성(형식 통과한 경우)에서 근거를 본 문항 수와 그중 실패 수 —
     * 재요청 전 "노트와 맞지 않는 문항" 비율의 자동 근사치.
     */
    data class Summary(
        val notes: Int,
        val ready: Int,
        val failed: Int,
        val formatPassed: Int,
        val formatFirstPassed: Int,
        val expectedQuestions: Int,
        val finalEvidencePassed: Int,
        val firstEvidenceChecked: Int,
        val firstEvidenceFailed: Int,
        val apiCalls: Int,
    ) {
        val firstEvidenceFailRate: Double? get() = if (firstEvidenceChecked == 0) null else firstEvidenceFailed.toDouble() / firstEvidenceChecked
    }

    companion object {
        fun of(
            generatedAt: String,
            props: AiProperties,
            notes: List<NoteResult>,
        ) = EvalReport(
            generatedAt = generatedAt,
            quizModel = props.quizModel,
            fallbackModel = props.quizFallback,
            minIntervalMs = props.minIntervalMs,
            summary =
                Summary(
                    notes = notes.size,
                    ready = notes.count { it.status == "READY" },
                    failed = notes.count { it.status != "READY" },
                    formatPassed = notes.count { it.formatPassed },
                    formatFirstPassed = notes.count { it.formatFirstPassed },
                    expectedQuestions = notes.sumOf { it.expectedQuestions },
                    finalEvidencePassed = notes.sumOf { it.evidencePassed },
                    firstEvidenceChecked = notes.sumOf { it.firstEvidenceChecked },
                    firstEvidenceFailed = notes.sumOf { it.firstEvidenceFailed },
                    apiCalls = notes.sumOf { it.apiCalls },
                ),
            notes = notes,
        )
    }
}

/**
 * 노트 하나의 결과.
 * - [formatPassed]: 최종 결과가 형식 검증을 통과했는가(근거까지 본 결과가 있는가).
 * - [formatFirstPassed]: 처음 생성(재시도 전)이 형식 검증을 통과했는가.
 * - [evidencePassed]: 최종 결과에서 근거 검증을 통과한 문항 수(형식 실패면 0).
 * - [formatRetries]·[evidenceRetries]: 형식 재시도·근거 재요청 횟수(각 0 또는 1). [apiCalls]: 실제 호출 수(백오프 재시도 포함).
 * - [failReason]: API.md failReason. [failDetail]: 형식 실패 코드(QUESTION_COUNT:… 등)나 근거 실패 문항 번호.
 * - [questions]: 마지막으로 검증한 문항 목록(근거 실패 문항 포함)과 각 문항의 근거 통과 여부 — 사람 검토용.
 *   형식 실패 목록이면 근거를 보지 않았으므로 모두 false.
 */
data class NoteResult(
    val file: String,
    val bodyLength: Int,
    val expectedQuestions: Int,
    val status: String,
    val formatPassed: Boolean,
    val formatFirstPassed: Boolean,
    val evidencePassed: Int,
    val firstEvidenceChecked: Int,
    val firstEvidenceFailed: Int,
    val formatRetries: Int,
    val evidenceRetries: Int,
    val apiCalls: Int,
    val fallbackUsed: Boolean,
    val failReason: String?,
    val failDetail: String?,
    val attempts: List<AttemptView>,
    val questions: List<QuestionView>,
) {
    data class AttemptView(
        val stage: String,
        val result: String,
        val detail: String?,
    )

    data class QuestionView(
        val question: String,
        val options: List<String>,
        val answerIndex: Int,
        val explanation: String,
        val evidence: String,
        val evidencePassed: Boolean,
    )

    companion object {
        fun of(
            file: String,
            body: String,
            r: QuizGeneration.Result,
            apiCalls: Int,
        ): NoteResult {
            val final = r.attempts.lastOrNull()?.validation
            val first = r.attempts.firstOrNull()?.validation
            val (firstChecked, firstFailed) =
                when (first) {
                    is QuizValidation.Valid -> first.questions.size to 0
                    is QuizValidation.EvidenceInvalid -> (first.passed.size + first.failed.size) to first.failed.size
                    else -> 0 to 0
                }
            return NoteResult(
                file = file,
                bodyLength = body.length,
                expectedQuestions = QuizService.expectedQuestionCount(body),
                status = if (r.questions != null) "READY" else "FAILED",
                formatPassed = final is QuizValidation.Valid || final is QuizValidation.EvidenceInvalid,
                formatFirstPassed = first is QuizValidation.Valid || first is QuizValidation.EvidenceInvalid,
                evidencePassed =
                    when (final) {
                        is QuizValidation.Valid -> final.questions.size
                        is QuizValidation.EvidenceInvalid -> final.passed.size
                        else -> 0
                    },
                firstEvidenceChecked = firstChecked,
                firstEvidenceFailed = firstFailed,
                formatRetries = r.attempts.count { it.stage == QuizGeneration.Stage.FORMAT_RETRY },
                evidenceRetries = r.attempts.count { it.stage == QuizGeneration.Stage.EVIDENCE_RETRY },
                apiCalls = apiCalls,
                fallbackUsed = r.fallbackUsed,
                failReason = r.failReason?.name,
                failDetail = if (r.failReason == null) null else r.attempts.lastOrNull()?.let(::detailOf),
                attempts = r.attempts.map { AttemptView(it.stage.name, resultOf(it), detailOf(it)) },
                questions = questionsOf(r),
            )
        }

        private fun resultOf(a: QuizGeneration.Attempt): String =
            when (val v = a.validation) {
                null -> "ERROR"
                is QuizValidation.Valid -> "VALID"
                is QuizValidation.FormatInvalid -> "FORMAT_INVALID"
                is QuizValidation.EvidenceInvalid -> "EVIDENCE_INVALID"
            }

        private fun detailOf(a: QuizGeneration.Attempt): String? =
            when (val v = a.validation) {
                null -> a.error?.name
                is QuizValidation.Valid -> null
                is QuizValidation.FormatInvalid -> v.reason
                is QuizValidation.EvidenceInvalid -> "EVIDENCE_FAILED:" + v.failed.joinToString(",") { "q$it" }
            }

        /** 마지막으로 검증한 문항 목록(실패 문항 포함)과 문항별 근거 통과 여부. 검증한 목록이 없으면 빈 목록. */
        private fun questionsOf(r: QuizGeneration.Result): List<QuestionView> {
            val a = r.attempts.lastOrNull { it.questions != null } ?: return emptyList()
            val failed =
                when (val v = a.validation) {
                    is QuizValidation.EvidenceInvalid -> v.failed.toSet()
                    is QuizValidation.Valid -> emptySet()
                    // 형식 실패: 근거를 보지 않았다 → 전부 통과 아님으로 표시
                    else -> a.questions!!.indices.toSet()
                }
            return a.questions!!.mapIndexed { i, q ->
                QuestionView(q.question, q.options, q.answerIndex, q.explanation, q.evidence, i !in failed)
            }
        }
    }
}
