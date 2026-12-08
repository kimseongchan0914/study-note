package com.studynote.ai

import org.springframework.boot.context.properties.ConfigurationProperties

/**
 * AI 설정(ARCH §6·§8). application.yml 의 `ai.*` ← 환경변수 AI_PROVIDER, AI_DAILY_LIMIT, AI_DAILY_REGEN_LIMIT,
 * AI_MIN_INTERVAL_MS, AI_TIMEOUT_MS, GEMINI_SUMMARY_MODEL, GEMINI_QUIZ_MODEL, GEMINI_QUIZ_FALLBACK_MODEL.
 */
@ConfigurationProperties("ai")
data class AiProperties(
    /** `fake`(기본, 로컬·CI·테스트) / `gemini`(운영, B5) */
    val provider: String = "fake",
    val dailyLimit: Int = 20,
    val dailyRegenLimit: Int = 5,
    val minIntervalMs: Long = 4_000,
    val timeoutMs: Long = 25_000,
    /** 429·503·타임아웃 뒤 재시도 전 대기(직전 호출 기준, 간격보다 짧으면 간격). 환경변수 없음 — 내부 기본값. */
    val retryBackoffMs: Long = 5_000,
    val summaryModel: String = "gemini-3.5-flash-lite",
    val quizModel: String = "gemini-3.6-flash",
    /** 빈 값이면 끔 */
    val quizFallbackModel: String = "",
    val worker: Worker = Worker(),
) {
    /** 퀴즈에 쓸 수 있는 모델: 퀴즈 모델 + (값이 있으면) 예비 모델 */
    val quizModels: List<String>
        get() = listOfNotNull(quizModel, quizFallbackModel.trim().takeIf { it.isNotEmpty() && it != quizModel })

    /** 예비 퀴즈 모델(없으면 null). 퀴즈 모델이 구글 429 로 막혔을 때 한 번 쓴다. */
    val quizFallback: String?
        get() = quizModels.getOrNull(1)

    data class Worker(
        /** false 면 @Scheduled 틱을 돌리지 않는다(테스트는 [AiJobWorker.tick]을 직접 부른다). */
        val enabled: Boolean = true,
        /** 틱 간격(ARCH §4: 1초) */
        val pollMs: Long = 1_000,
    )
}
