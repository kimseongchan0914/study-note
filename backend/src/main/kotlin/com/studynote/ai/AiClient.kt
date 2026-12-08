package com.studynote.ai

/**
 * AI 제공자와 통신하는 유일한 창구(ARCH §2). 구현은 [FakeAiClient](AI_PROVIDER=fake, 기본)와 GeminiAiClient(B5).
 * 구현은 예외 대신 [AiResult]로 실패를 알린다. 타임아웃(AI_TIMEOUT_MS)은 구현이 지키고 [AiResult.Temporary]로 준다.
 * 구현은 **재시도하지 않고** 한 번 호출한 결과만 준다. 하루 상한·호출 간격·429/503 백오프 재시도·모델 차단은
 * 구현이 신경 쓰지 않는다 — 호출하는 쪽이 [AiCallGate]를 거친다.
 */
interface AiClient {
    fun summarize(body: String): AiResult<SummaryOutput>

    /**
     * 퀴즈 [count]개 문항을 만든다(검증은 호출하는 쪽이 [com.studynote.quiz.QuizValidator]로).
     * [keep]: 근거 재요청 때 이미 통과한 문항(처음 생성이면 빈 목록). 구현은 keep 을 프롬프트에 넣어 겹치지 않는
     * 새 문항 `count - keep.size`개만 요청하고(프롬프트·스키마는 [com.studynote.quiz.QuizPrompt]), 결과는 **keep(순서 그대로) + 새 문항** = [count]개.
     * 응답을 해석할 수 없으면 [AiResult.InvalidOutput]. 문항 수·보기·근거가 틀린 응답도 Success 로 주고 검증기가 거른다.
     * [model]: 부를 모델. null 이면 퀴즈 모델(GEMINI_QUIZ_MODEL). 처리기가 예비 모델(GEMINI_QUIZ_FALLBACK_MODEL)로 바꿀 때 준다.
     */
    fun generateQuiz(
        body: String,
        count: Int,
        keep: List<Question>,
        model: String? = null,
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
