package com.studynote.ai

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.github.tomakehurst.wiremock.WireMockServer
import com.github.tomakehurst.wiremock.client.WireMock.aResponse
import com.github.tomakehurst.wiremock.client.WireMock.equalTo
import com.github.tomakehurst.wiremock.client.WireMock.matchingJsonPath
import com.github.tomakehurst.wiremock.client.WireMock.okJson
import com.github.tomakehurst.wiremock.client.WireMock.post
import com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor
import com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo
import com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo
import com.github.tomakehurst.wiremock.core.WireMockConfiguration.options
import com.github.tomakehurst.wiremock.stubbing.Scenario
import com.studynote.MutableClock
import io.mockk.every
import io.mockk.justRun
import io.mockk.mockk
import io.mockk.verify
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.slf4j.LoggerFactory
import java.time.Duration
import java.time.Instant

/**
 * GeminiAiClient 를 WireMock(가짜 Gemini REST)으로 검증한다. 실제 키·실제 호출 없음.
 * 클라이언트는 재시도하지 않으므로 클라이언트 단독 테스트는 "요청 1번 → 결과 하나"이고,
 * 429·503 백오프 재시도는 [AiCallGate]와 함께(사용량 서비스는 mock) 확인한다.
 */
class GeminiAiClientTest {
    private val wm = WireMockServer(options().dynamicPort())
    private val mapper = jacksonObjectMapper()
    private val props = AiProperties(summaryModel = "test-summary-model", timeoutMs = 2_000)
    private lateinit var client: GeminiAiClient
    private val logs = ListAppender<ILoggingEvent>()
    private val logger = LoggerFactory.getLogger(GeminiAiClient::class.java) as Logger

    private val path = "/v1beta/models/test-summary-model:generateContent"
    private val noteBody = "# 비밀 노트\n노트 본문은 로그에 남으면 안 되는 내용이다."

    @BeforeEach
    fun start() {
        wm.start()
        client = clientWith(props)
        logs.start()
        logger.addAppender(logs)
    }

    @AfterEach
    fun stop() {
        logger.detachAppender(logs)
        wm.stop()
    }

    private fun clientWith(p: AiProperties) = GeminiAiClient(p, GeminiProperties(apiKey = API_KEY, baseUrl = wm.baseUrl()), mapper)

    private fun success(text: String) =
        mapper.writeValueAsString(
            mapOf(
                "candidates" to
                    listOf(
                        mapOf(
                            "content" to mapOf("role" to "model", "parts" to listOf(mapOf("text" to text))),
                            "finishReason" to "STOP",
                        ),
                    ),
            ),
        )

    private val okLines = """{"lines":["첫 문장.","둘째 문장.","셋째 문장."]}"""

    private fun error(
        code: Int,
        status: String,
    ) = """{"error":{"code":$code,"message":"secret detail $API_KEY 비밀 노트","status":"$status"}}"""

    private fun stub(
        status: Int,
        body: String,
    ) = wm.stubFor(post(urlPathEqualTo(path)).willReturn(aResponse().withStatus(status).withHeader("Content-Type", "application/json").withBody(body)))

    private fun logText() = logs.list.joinToString("\n") { it.formattedMessage }

    // ------------------------------------------------------------------ 정상

    @Test
    fun `정상 응답 - generateContent 로 요청하고 구조화 출력의 lines 를 준다`() {
        stub(200, success(okLines))
        val result = client.summarize(noteBody)
        assertThat(result).isEqualTo(AiResult.Success(SummaryOutput(listOf("첫 문장.", "둘째 문장.", "셋째 문장."))))

        wm.verify(
            1,
            postRequestedFor(urlEqualTo(path))
                .withHeader("Content-Type", equalTo("application/json"))
                .withRequestBody(matchingJsonPath("$.contents[0].role", equalTo("user")))
                .withRequestBody(matchingJsonPath("$.contents[0].parts[0].text", equalTo(noteBody)))
                .withRequestBody(matchingJsonPath("$.systemInstruction.parts[0].text"))
                .withRequestBody(matchingJsonPath("$.generationConfig.responseMimeType", equalTo("application/json")))
                .withRequestBody(matchingJsonPath("$.generationConfig.responseJsonSchema.properties.lines.type", equalTo("array"))),
        )
        // 프롬프트는 resources/prompts/summary.txt 원문
        val sent = mapper.readTree(wm.allServeEvents.single().request.bodyAsString)
        assertThat(sent["systemInstruction"]["parts"][0]["text"].asText())
            .isEqualTo(javaClass.classLoader.getResource("prompts/summary.txt")!!.readText())
    }

    @Test
    fun `API 키는 x-goog-api-key 헤더로만 보내고 URL 에는 넣지 않는다`() {
        stub(200, success(okLines))
        client.summarize(noteBody)
        val req = wm.allServeEvents.single().request
        assertThat(req.getHeader("x-goog-api-key")).isEqualTo(API_KEY)
        assertThat(req.absoluteUrl).doesNotContain(API_KEY).doesNotContain("key=")
        assertThat(req.queryParams).isEmpty()
        assertThat(req.url).isEqualTo(path)
    }

    @Test
    fun `모델 이름은 설정값(GEMINI_SUMMARY_MODEL)을 그대로 경로에 쓴다`() {
        wm.stubFor(post(urlPathEqualTo("/v1beta/models/other-model-1:generateContent")).willReturn(okJson(success(okLines))))
        val result = clientWith(props.copy(summaryModel = "other-model-1")).summarize(noteBody)
        assertThat(result).isInstanceOf(AiResult.Success::class.java)
    }

    @Test
    fun `생각(thought) 부분은 빼고 여러 part 의 text 를 이어 붙인다`() {
        val body =
            mapper.writeValueAsString(
                mapOf(
                    "candidates" to
                        listOf(
                            mapOf(
                                "content" to
                                    mapOf(
                                        "parts" to
                                            listOf(
                                                mapOf("text" to "생각 중...", "thought" to true),
                                                mapOf("text" to """{"lines":["가.","나."""),
                                                mapOf("text" to """","다."]}"""),
                                            ),
                                    ),
                            ),
                        ),
                ),
            )
        stub(200, body)
        assertThat(client.summarize(noteBody)).isEqualTo(AiResult.Success(SummaryOutput(listOf("가.", "나.", "다."))))
    }

    // ------------------------------------------------------------------ 오류(클라이언트는 재시도하지 않음)

    @Test
    fun `429 는 RateLimited, 한 번만 부른다`() {
        stub(429, error(429, "RESOURCE_EXHAUSTED"))
        assertThat(client.summarize(noteBody)).isEqualTo(AiResult.RateLimited)
        wm.verify(1, postRequestedFor(urlEqualTo(path)))
    }

    @Test
    fun `503 과 500 은 Temporary, 한 번만 부른다`() {
        stub(503, error(503, "UNAVAILABLE"))
        assertThat(client.summarize(noteBody)).isEqualTo(AiResult.Temporary)
        stub(500, error(500, "INTERNAL"))
        assertThat(client.summarize(noteBody)).isEqualTo(AiResult.Temporary)
        wm.verify(2, postRequestedFor(urlEqualTo(path)))
    }

    @Test
    fun `400·403·404 는 ConfigError`() {
        for ((code, name) in listOf(400 to "INVALID_ARGUMENT", 403 to "PERMISSION_DENIED", 404 to "NOT_FOUND")) {
            stub(code, error(code, name))
            assertThat(client.summarize(noteBody)).`as`("$code").isEqualTo(AiResult.ConfigError)
        }
    }

    @Test
    fun `타임아웃(AI_TIMEOUT_MS)은 Temporary`() {
        wm.stubFor(post(urlPathEqualTo(path)).willReturn(okJson(success(okLines)).withFixedDelay(1_500)))
        val started = System.nanoTime()
        assertThat(clientWith(props.copy(timeoutMs = 300)).summarize(noteBody)).isEqualTo(AiResult.Temporary)
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(Duration.ofMillis(1_400))
        assertThat(logText()).contains("TIMEOUT")
    }

    @Test
    fun `연결 실패도 Temporary`() {
        val port = wm.port()
        wm.stop()
        val c = GeminiAiClient(props, GeminiProperties(apiKey = API_KEY, baseUrl = "http://localhost:$port"), mapper)
        assertThat(c.summarize(noteBody)).isEqualTo(AiResult.Temporary)
        wm.start()
    }

    // ------------------------------------------------------------------ 퀴즈(전송만 — 프롬프트·스키마는 QuizPrompt)

    private val quizPath = "/v1beta/models/${props.quizModel}:generateContent"

    private fun quizJson(vararg tags: String) =
        mapper.writeValueAsString(
            mapOf(
                "questions" to
                    tags.map { t ->
                        mapOf(
                            "question" to "$t 질문",
                            "options" to listOf("$t-1", "$t-2", "$t-3", "$t-4"),
                            "answerIndex" to 1,
                            "explanation" to "$t 해설",
                            "evidence" to "$t 근거",
                        )
                    },
            ),
        )

    @Test
    fun `퀴즈 처음 생성 - 퀴즈 모델로 quiz 프롬프트·문항 수 스키마를 보내고 questions 를 준다`() {
        wm.stubFor(post(urlPathEqualTo(quizPath)).willReturn(okJson(success(quizJson("a", "b", "c")))))
        val result = client.generateQuiz(noteBody, 3, emptyList())
        assertThat(result).isInstanceOf(AiResult.Success::class.java)
        assertThat((result as AiResult.Success).value.questions.map { it.question }).containsExactly("a 질문", "b 질문", "c 질문")

        val sent = mapper.readTree(wm.allServeEvents.single().request.bodyAsString)
        assertThat(sent["contents"][0]["parts"][0]["text"].asText()).isEqualTo(noteBody)
        assertThat(sent["systemInstruction"]["parts"][0]["text"].asText()).isEqualTo(com.studynote.quiz.QuizPrompt.initial(3))
        assertThat(mapper.convertValue(sent["generationConfig"]["responseJsonSchema"], Map::class.java))
            .isEqualTo(mapper.convertValue(com.studynote.quiz.QuizPrompt.schema(3), Map::class.java))
    }

    @Test
    fun `근거 재요청 - 새 문항 수만큼만 요청하고 결과는 keep(순서 그대로) + 새 문항`() {
        wm.stubFor(post(urlPathEqualTo(quizPath)).willReturn(okJson(success(quizJson("new")))))
        val keep =
            listOf("k1", "k2").map { Question("$it 질문", listOf("1", "2", "3", "4"), 0, "해설", "근거") }
        val result = client.generateQuiz(noteBody, 3, keep) as AiResult.Success
        assertThat(result.value.questions.map { it.question }).containsExactly("k1 질문", "k2 질문", "new 질문")

        val sent = mapper.readTree(wm.allServeEvents.single().request.bodyAsString)
        assertThat(sent["systemInstruction"]["parts"][0]["text"].asText()).isEqualTo(com.studynote.quiz.QuizPrompt.retry(1, keep, mapper))
        assertThat(mapper.convertValue(sent["generationConfig"]["responseJsonSchema"], Map::class.java))
            .isEqualTo(mapper.convertValue(com.studynote.quiz.QuizPrompt.schema(1), Map::class.java))
    }

    @Test
    fun `퀴즈 모델을 넘기면(예비 모델) 그 모델 경로로 보낸다`() {
        wm.stubFor(post(urlPathEqualTo("/v1beta/models/fallback-model:generateContent")).willReturn(okJson(success(quizJson("a", "b", "c")))))
        assertThat(client.generateQuiz(noteBody, 3, emptyList(), "fallback-model")).isInstanceOf(AiResult.Success::class.java)
        assertThat(wm.allServeEvents.single().request.url).isEqualTo("/v1beta/models/fallback-model:generateContent")
    }

    @Test
    fun `퀴즈 응답을 해석할 수 없으면 InvalidOutput, 429 는 RateLimited`() {
        wm.stubFor(post(urlPathEqualTo(quizPath)).willReturn(okJson(success("""{"questions":[{"question":"q"}]}"""))))
        assertThat(client.generateQuiz(noteBody, 3, emptyList())).isInstanceOf(AiResult.InvalidOutput::class.java)
        wm.stubFor(post(urlPathEqualTo(quizPath)).willReturn(aResponse().withStatus(429).withHeader("Content-Type", "application/json").withBody(error(429, "RESOURCE_EXHAUSTED"))))
        assertThat(client.generateQuiz(noteBody, 3, emptyList())).isEqualTo(AiResult.RateLimited)
    }

    @Test
    fun `잘못된 JSON 은 InvalidOutput - 응답 자체, 출력 text, 스키마 불일치, 후보 없음`() {
        val cases =
            listOf(
                "응답이 JSON 아님" to "not json at all",
                "출력 text 가 JSON 아님" to success("요약: 첫 문장. 둘째 문장."),
                "lines 없음" to success("""{"summary":["a","b","c"]}"""),
                "lines 가 문자열 배열 아님" to success("""{"lines":[1,2,3]}"""),
                "후보 없음(차단)" to """{"promptFeedback":{"blockReason":"SAFETY"}}""",
                "잘린 출력" to """{"candidates":[{"content":{"parts":[{"text":"{\"lines\":[\"a\""}]},"finishReason":"MAX_TOKENS"}]}""",
            )
        for ((name, body) in cases) {
            stub(200, body)
            assertThat(client.summarize(noteBody)).`as`(name).isInstanceOf(AiResult.InvalidOutput::class.java)
        }
    }

    @Test
    fun `로그에는 상태 코드와 오류 이름만 - 키·본문·오류 메시지는 남기지 않는다`() {
        stub(403, error(403, "PERMISSION_DENIED"))
        client.summarize(noteBody)
        stub(429, """{"error":{"code":429,"message":"x","status":"<script>$API_KEY</script>"}}""")
        client.summarize(noteBody)
        stub(200, success("not json"))
        client.summarize(noteBody)

        val text = logText()
        assertThat(text).contains("status=403").contains("PERMISSION_DENIED").contains("status=429").contains("UNKNOWN")
        assertThat(text).doesNotContain(API_KEY).doesNotContain("secret detail").doesNotContain("비밀 노트").doesNotContain("not json")
    }

    @Test
    fun `키가 비어 있으면 만들 수 없다(AI_PROVIDER=gemini 인데 GEMINI_API_KEY 없음)`() {
        assertThatThrownBy { GeminiAiClient(props, GeminiProperties(apiKey = " ", baseUrl = wm.baseUrl()), mapper) }
            .isInstanceOf(IllegalStateException::class.java)
            .hasMessageContaining("GEMINI_API_KEY")
        assertThat(GeminiProperties(apiKey = API_KEY).toString()).doesNotContain(API_KEY)
    }

    // ------------------------------------------------------------------ 게이트와 함께: 429·503 백오프 1회 재시도

    private val clock = MutableClock().apply { setTo(Instant.parse("2026-12-08T03:00:00Z")) }
    private val sleeps = mutableListOf<Duration>()
    private val usage =
        mockk<AiUsageService> {
            every { reserveCall(any()) } returns Reservation.Granted
            justRun { blockModel(any()) }
        }

    private fun gate() =
        AiCallGate(usage, props, clock) {
            sleeps += it
            clock.advance(it)
        }

    private fun stubSequence(vararg responses: Pair<Int, String>) {
        responses.forEachIndexed { i, (status, body) ->
            val state = if (i == 0) Scenario.STARTED else "call-$i"
            wm.stubFor(
                post(urlPathEqualTo(path))
                    .inScenario("seq")
                    .whenScenarioStateIs(state)
                    .willReturn(aResponse().withStatus(status).withHeader("Content-Type", "application/json").withBody(body))
                    .willSetStateTo("call-${i + 1}"),
            )
        }
    }

    @Test
    fun `429 → 백오프 → 재시도 성공 - 두 번 예약하고 모델은 막지 않는다`() {
        stubSequence(429 to error(429, "RESOURCE_EXHAUSTED"), 200 to success(okLines))
        val r = gate().call(props.summaryModel) { client.summarize(noteBody) }
        assertThat(r).isEqualTo(GateResult.Called(AiResult.Success(SummaryOutput(listOf("첫 문장.", "둘째 문장.", "셋째 문장.")))))
        wm.verify(2, postRequestedFor(urlEqualTo(path)))
        verify(exactly = 2) { usage.reserveCall(props.summaryModel) }
        verify(exactly = 0) { usage.blockModel(any()) }
        assertThat(sleeps).containsExactly(Duration.ofMillis(props.retryBackoffMs))
    }

    @Test
    fun `429 → 재시도도 429 면 RateLimited 이고 그때만 모델을 막는다`() {
        stubSequence(429 to error(429, "RESOURCE_EXHAUSTED"), 429 to error(429, "RESOURCE_EXHAUSTED"))
        val r = gate().call(props.summaryModel) { client.summarize(noteBody) }
        assertThat(r).isEqualTo(GateResult.Called(AiResult.RateLimited))
        assertThat(r.failReason).isEqualTo(FailReason.AI_LIMIT_REACHED)
        wm.verify(2, postRequestedFor(urlEqualTo(path)))
        verify(exactly = 2) { usage.reserveCall(props.summaryModel) }
        verify(exactly = 1) { usage.blockModel(props.summaryModel) }
    }

    @Test
    fun `503 → 재시도 성공, 503 두 번이면 AI_TEMPORARY`() {
        stubSequence(503 to error(503, "UNAVAILABLE"), 200 to success(okLines), 503 to error(503, "UNAVAILABLE"), 503 to error(503, "UNAVAILABLE"))
        val g = gate()
        assertThat(g.call(props.summaryModel) { client.summarize(noteBody) }.failReason).isNull()
        val second = g.call(props.summaryModel) { client.summarize(noteBody) }
        assertThat(second).isEqualTo(GateResult.Called(AiResult.Temporary))
        assertThat(second.failReason).isEqualTo(FailReason.AI_TEMPORARY)
        wm.verify(4, postRequestedFor(urlEqualTo(path)))
        verify(exactly = 0) { usage.blockModel(any()) }
    }

    @Test
    fun `400·403·404·형식 오류는 재시도하지 않는다`() {
        for ((status, body) in listOf(400 to error(400, "INVALID_ARGUMENT"), 403 to error(403, "PERMISSION_DENIED"), 200 to success("x"))) {
            wm.resetRequests()
            stub(status, body)
            gate().call(props.summaryModel) { client.summarize(noteBody) }
            wm.verify(1, postRequestedFor(urlEqualTo(path)))
        }
    }

    @Test
    fun `재시도 직전 예약이 거절되면 다시 부르지 않고 Rejected(LIMITED)`() {
        every { usage.reserveCall(any()) } returnsMany
            listOf(Reservation.Granted, Reservation.Rejected(LimitReason.DAILY, Instant.parse("2026-12-08T08:00:00Z")))
        stub(429, error(429, "RESOURCE_EXHAUSTED"))
        val r = gate().call(props.summaryModel) { client.summarize(noteBody) }
        assertThat(r).isEqualTo(GateResult.Rejected(LimitReason.DAILY))
        assertThat(r.failReason).isEqualTo(FailReason.AI_LIMIT_REACHED)
        wm.verify(1, postRequestedFor(urlEqualTo(path)))
        verify(exactly = 0) { usage.blockModel(any()) }
    }

    @Test
    fun `게이트는 호출마다 INFO 한 줄 - 모델·재시도 여부·결과 종류만, 키·본문·응답 내용은 없다`() {
        val gateLogs = ListAppender<ILoggingEvent>().apply { start() }
        val gateLogger = LoggerFactory.getLogger(AiCallGate::class.java) as Logger
        gateLogger.addAppender(gateLogs)
        try {
            val g = gate()
            stubSequence(
                429 to error(429, "RESOURCE_EXHAUSTED"),
                200 to success(okLines),
                503 to error(503, "UNAVAILABLE"),
                200 to success("응답 원문 비밀 노트 not json"),
            )
            g.call(props.summaryModel) { client.summarize(noteBody) } // 429 → 재시도 성공
            g.call(props.summaryModel) { client.summarize(noteBody) } // 503 → 재시도 형식 오류
            every { usage.reserveCall(any()) } returns Reservation.Rejected(LimitReason.DAILY, Instant.parse("2026-12-08T08:00:00Z"))
            g.call(props.summaryModel) { client.summarize(noteBody) } // 예약 거절(호출 없음)

            val lines = gateLogs.list.map { it.level.toString() + " " + it.formattedMessage }
            assertThat(lines).containsExactly(
                "INFO ai call model=test-summary-model retry=false result=RATE_LIMITED_429",
                "INFO ai call model=test-summary-model retry=true result=OK",
                "INFO ai call model=test-summary-model retry=false result=TEMPORARY_5XX_OR_TIMEOUT",
                "INFO ai call model=test-summary-model retry=true result=INVALID_OUTPUT",
                "INFO ai call model=test-summary-model retry=false result=REJECTED_DAILY",
            )
            val text = lines.joinToString("\n")
            assertThat(text)
                .doesNotContain(API_KEY)
                .doesNotContain("비밀 노트")
                .doesNotContain("노트 본문")
                .doesNotContain("첫 문장")
                .doesNotContain("not json")
                .doesNotContain("secret detail")
        } finally {
            gateLogger.detachAppender(gateLogs)
        }
    }

    companion object {
        const val API_KEY = "test-gemini-key-DO-NOT-LEAK-123"
    }
}
