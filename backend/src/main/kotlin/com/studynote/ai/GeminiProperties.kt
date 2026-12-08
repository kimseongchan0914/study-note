package com.studynote.ai

import org.springframework.boot.context.properties.ConfigurationProperties

/**
 * Gemini 연결 설정. application.yml 의 `ai.gemini.*` ← 환경변수 GEMINI_API_KEY.
 * 키가 로그·예외 메시지·설정 덤프에 찍히지 않게 data class 로 두지 않고 [toString]을 가린다.
 */
@ConfigurationProperties("ai.gemini")
class GeminiProperties(
    /** 비밀. `x-goog-api-key` 헤더로만 보낸다(URL 금지, ARCH §9). */
    val apiKey: String = "",
    /** 테스트(WireMock)만 바꾼다. */
    val baseUrl: String = "https://generativelanguage.googleapis.com",
) {
    override fun toString(): String = "GeminiProperties(apiKey=***, baseUrl=$baseUrl)"
}
