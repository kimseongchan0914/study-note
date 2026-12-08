package com.studynote.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import org.slf4j.LoggerFactory
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.core.io.ClassPathResource
import org.springframework.http.MediaType
import org.springframework.http.client.JdkClientHttpRequestFactory
import org.springframework.stereotype.Component
import org.springframework.web.client.ResourceAccessException
import org.springframework.web.client.RestClient
import java.net.http.HttpClient
import java.net.http.HttpTimeoutException
import java.time.Duration

/**
 * AI_PROVIDER=gemini(운영)일 때만 빈이 된다. Gemini 와 통신하는 유일한 코드(ARCH §2).
 *
 * - `POST {baseUrl}/v1beta/models/{model}:generateContent`, Spring [RestClient](요청·응답 로깅 인터셉터 없음).
 * - API 키는 `x-goog-api-key` 헤더로만 보낸다. URL(`?key=`)에 넣지 않는다(예외 메시지·접근 로그에 URL 이 남음, ARCH §9).
 * - 구조화 출력: `generationConfig.responseMimeType = application/json` + `generationConfig.responseJsonSchema`.
 * - 타임아웃 AI_TIMEOUT_MS(연결·응답). 모델 이름은 환경변수(GEMINI_*_MODEL)로만 정한다.
 * - **재시도하지 않는다.** 한 번 호출한 결과만 준다: 429 → [AiResult.RateLimited], 408·5xx·타임아웃·연결 실패 → [AiResult.Temporary],
 *   그 밖의 4xx(400·401·403·404 …) → [AiResult.ConfigError], 해석 불가 → [AiResult.InvalidOutput].
 *   백오프 재시도·모델 차단은 [AiCallGate]가 한다(재시도도 reserveCall 로 센다).
 * - 로그에는 노트 본문·프롬프트·응답 본문·키를 남기지 않는다. 오류는 HTTP 상태 코드와 오류 이름(`error.status`)만.
 */
@Component
@ConditionalOnProperty(prefix = "ai", name = ["provider"], havingValue = "gemini")
class GeminiAiClient(
    private val props: AiProperties,
    gemini: GeminiProperties,
    private val mapper: ObjectMapper,
) : AiClient {
    private val log = LoggerFactory.getLogger(javaClass)
    private val summaryPrompt = ClassPathResource(SUMMARY_PROMPT).getContentAsString(Charsets.UTF_8)
    private val rest: RestClient

    init {
        check(gemini.apiKey.isNotBlank()) { "AI_PROVIDER=gemini 이면 GEMINI_API_KEY 가 필요합니다." }
        val timeout = Duration.ofMillis(props.timeoutMs)
        val http =
            HttpClient
                .newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(timeout)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build()
        // 스프링 부트의 RestClient.Builder 빈(관측·커스터마이저)을 쓰지 않고 직접 만든다 — 붙는 인터셉터가 없게.
        rest =
            RestClient
                .builder()
                .baseUrl(gemini.baseUrl)
                .requestFactory(JdkClientHttpRequestFactory(http).apply { setReadTimeout(timeout) })
                .defaultHeader(API_KEY_HEADER, gemini.apiKey)
                .build()
    }

    override fun summarize(body: String): AiResult<SummaryOutput> =
        generate(props.summaryModel, summaryPrompt, body, SUMMARY_SCHEMA) { json ->
            val lines = json.path("lines")
            if (!lines.isArray || lines.any { !it.isTextual }) null else SummaryOutput(lines.map { it.textValue() })
        }

    /** 퀴즈 프롬프트·스키마·검증은 B6(#15) 몫. 그 전까지 퀴즈 처리기가 없으므로 불리지 않는다. */
    override fun generateQuiz(
        body: String,
        count: Int,
        keep: List<Question>,
    ): AiResult<QuizOutput> = throw UnsupportedOperationException("quiz generation is implemented in B6 (#15)")

    private fun <T> generate(
        model: String,
        systemPrompt: String,
        userText: String,
        schema: Map<String, Any>,
        parse: (JsonNode) -> T?,
    ): AiResult<T> {
        val request =
            mapOf(
                "systemInstruction" to mapOf("parts" to listOf(mapOf("text" to systemPrompt))),
                "contents" to listOf(mapOf("role" to "user", "parts" to listOf(mapOf("text" to userText)))),
                "generationConfig" to
                    mapOf(
                        "responseMimeType" to "application/json",
                        "responseJsonSchema" to schema,
                    ),
            )
        return try {
            rest
                .post()
                .uri("/v1beta/models/{model}:generateContent", model)
                .contentType(MediaType.APPLICATION_JSON)
                .accept(MediaType.APPLICATION_JSON)
                .body(mapper.writeValueAsString(request))
                .exchange<AiResult<T>> { _, res ->
                    val status = res.statusCode.value()
                    val bytes = res.body.use { it.readNBytes(MAX_RESPONSE_BYTES) }
                    if (status in 200..299) {
                        read(model, bytes, parse)
                    } else {
                        log.warn("gemini error: model={} status={} error={}", model, status, errorName(bytes))
                        when {
                            status == 429 -> AiResult.RateLimited
                            status == 408 || status >= 500 -> AiResult.Temporary
                            else -> AiResult.ConfigError
                        }
                    }
                }!!
        } catch (e: ResourceAccessException) {
            // 예외 메시지에는 URL 이 들어 있다(키는 없음). 그래도 메시지는 남기지 않고 종류만.
            val timedOut = generateSequence<Throwable>(e) { it.cause }.any { it is HttpTimeoutException || it is java.net.SocketTimeoutException }
            log.warn("gemini error: model={} status=- error={}", model, if (timedOut) "TIMEOUT" else "IO_ERROR")
            AiResult.Temporary
        }
    }

    /** 성공 응답: candidates[0].content.parts[].text(생각 부분 제외)를 이어 붙여 JSON 으로 읽는다. */
    private fun <T> read(
        model: String,
        bytes: ByteArray,
        parse: (JsonNode) -> T?,
    ): AiResult<T> {
        val root = runCatching { mapper.readTree(bytes) }.getOrNull() ?: return invalid(model, "RESPONSE_NOT_JSON")
        val candidate = root.path("candidates").path(0)
        val text =
            candidate
                .path("content")
                .path("parts")
                .filterNot { it.path("thought").asBoolean(false) }
                .mapNotNull { it.path("text").textValue() }
                .joinToString("")
        if (text.isBlank()) return invalid(model, "EMPTY:" + safeName(candidate.path("finishReason").textValue()))
        val json = runCatching { mapper.readTree(text) }.getOrNull() ?: return invalid(model, "OUTPUT_NOT_JSON")
        val value = parse(json) ?: return invalid(model, "SCHEMA_MISMATCH")
        return AiResult.Success(value)
    }

    private fun invalid(
        model: String,
        detail: String,
    ): AiResult.InvalidOutput {
        log.warn("gemini invalid output: model={} detail={}", model, detail)
        return AiResult.InvalidOutput(detail)
    }

    /** 오류 응답의 `error.status`(예: RESOURCE_EXHAUSTED). 메시지(`error.message`)는 읽지 않는다. */
    private fun errorName(bytes: ByteArray): String {
        val error = runCatching { mapper.readTree(bytes) }.getOrNull()?.path("error") ?: return "UNKNOWN"
        return safeName(error.path("status").textValue() ?: error.path("code").takeIf { it.isTextual }?.textValue())
    }

    companion object {
        const val API_KEY_HEADER = "x-goog-api-key"
        const val SUMMARY_PROMPT = "prompts/summary.txt"
        private const val MAX_RESPONSE_BYTES = 1 shl 20
        private val NAME = Regex("^[A-Za-z0-9_.]{1,64}$")

        /** 로그에 남길 이름: 짧은 영문 식별자만, 아니면 UNKNOWN */
        private fun safeName(s: String?): String = s?.takeIf { NAME.matches(it) } ?: "UNKNOWN"

        /** 요약 응답 스키마(JSON Schema). 줄 수(3~5)는 처리기가 다시 검증한다. */
        val SUMMARY_SCHEMA: Map<String, Any> =
            mapOf(
                "type" to "object",
                "properties" to
                    mapOf(
                        "lines" to
                            mapOf(
                                "type" to "array",
                                "items" to mapOf("type" to "string"),
                                "minItems" to 3,
                                "maxItems" to 5,
                            ),
                    ),
                "required" to listOf("lines"),
            )
    }
}
