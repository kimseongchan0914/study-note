package com.studynote.ai

/**
 * AI 제공자와 통신하는 유일한 창구(ARCH §2). 구현은 [FakeAiClient](AI_PROVIDER=fake, 기본)와 GeminiAiClient(B5).
 * 구현은 예외 대신 [AiResult]로 실패를 알린다. 타임아웃(AI_TIMEOUT_MS)은 구현이 지키고 [AiResult.Temporary]로 준다.
 * 구현은 **재시도하지 않고** 한 번 호출한 결과만 준다. 하루 상한·호출 간격·429/503 백오프 재시도·모델 차단은
 * 구현이 신경 쓰지 않는다 — 호출하는 쪽이 [AiCallGate]를 거친다.
 */
interface AiClient {
    fun summarize(body: String): AiResult<SummaryOutput>

    /** [keep]: 이미 통과한 문항(근거 재요청 때 프롬프트에 넣음). 결과는 [count]개 문항 전체. */
    fun generateQuiz(
        body: String,
        count: Int,
        keep: List<Question>,
    ): AiResult<QuizOutput>
}

data class SummaryOutput(
    val lines: List<String>,
)

data class QuizOutput(
    val questions: List<Question>,
)

/** quiz.questions JSONB 한 문항(ARCH §3) */
data class Question(
    val question: String,
    val options: List<String>,
    val answerIndex: Int,
    val explanation: String,
    val evidence: String,
)

/** AI 호출 결과. 실패 종류는 API.md §1 failReason 으로 이어진다. */
sealed interface AiResult<out T> {
    data class Success<T>(
        val value: T,
    ) : AiResult<T>

    /**
     * 제공자 429(이번 호출 한 번의 결과). [AiCallGate]가 백오프 후 1회 다시 부르고,
     * 그 재시도도 429면 해당 모델을 다음 태평양 자정까지 막는다(LIMITED).
     */
    data object RateLimited : AiResult<Nothing>

    /** 키·권한(403)·모델 없음(404)·400 */
    data object ConfigError : AiResult<Nothing>

    /** 503·그 밖의 5xx·타임아웃·연결 실패(이번 호출 한 번의 결과). [AiCallGate]가 백오프 후 1회 다시 부른다. */
    data object Temporary : AiResult<Nothing>

    /** 응답을 해석할 수 없음(형식 오류) */
    data class InvalidOutput(
        val detail: String,
    ) : AiResult<Nothing>

    /** [AiCallGate]가 백오프 후 1회 다시 부를 결과인가(429·503·타임아웃) */
    val retryable: Boolean get() = this is RateLimited || this is Temporary
}

/** API.md §1 failReason. summary.fail_reason·quiz.fail_reason·ai_job.last_error 에 [name] 그대로 쓴다. */
enum class FailReason {
    AI_LIMIT_REACHED,
    AI_CONFIG_ERROR,
    AI_TEMPORARY,
    AI_INVALID_OUTPUT,
    ;

    companion object {
        /** 실패 결과 → failReason. 성공이면 null. */
        fun of(result: AiResult<*>): FailReason? =
            when (result) {
                is AiResult.Success -> null
                AiResult.RateLimited -> AI_LIMIT_REACHED
                AiResult.ConfigError -> AI_CONFIG_ERROR
                AiResult.Temporary -> AI_TEMPORARY
                is AiResult.InvalidOutput -> AI_INVALID_OUTPUT
            }
    }
}
