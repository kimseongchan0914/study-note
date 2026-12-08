package com.studynote.ai

import com.studynote.ApiTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.http.HttpStatus
import java.sql.Date
import java.time.Instant
import java.time.LocalDate

class AiUsageApiTest : ApiTest() {
    @Autowired
    lateinit var usage: AiUsageService

    @Autowired
    lateinit var props: AiProperties

    @BeforeEach
    fun clean() {
        jdbc.execute("truncate ai_usage_day, ai_model_block")
        clock.setTo(Instant.parse("2026-12-08T03:00:00Z")) // 태평양 2026-12-07
    }

    @Test
    fun `GET api ai usage 는 API_md 7장 필드를 그대로 준다`() {
        jdbc.update("insert into ai_usage_day values (?, 12, 2)", Date.valueOf(LocalDate.parse("2026-12-07")))
        val res = get("/api/ai/usage")
        assertThat(res.status).isEqualTo(200)
        val j = res.json()
        assertThat(j.fieldNames().asSequence().toList()).containsExactly(
            "used", "limit", "regenUsed", "regenLimit", "resetAt", "blocked", "summaryBlocked", "quizBlocked", "blockedReason",
        )
        assertThat(j["used"].asInt()).isEqualTo(12)
        assertThat(j["limit"].asInt()).isEqualTo(props.dailyLimit)
        assertThat(j["regenUsed"].asInt()).isEqualTo(2)
        assertThat(j["regenLimit"].asInt()).isEqualTo(props.dailyRegenLimit)
        assertThat(j["resetAt"].asText()).isEqualTo("2026-12-08T08:00:00Z")
        assertThat(j["blocked"].asBoolean()).isFalse()
        assertThat(j["summaryBlocked"].asBoolean()).isFalse()
        assertThat(j["quizBlocked"].asBoolean()).isFalse()
        assertThat(j["blockedReason"].isNull).isTrue()
    }

    @Test
    fun `행이 없는 날은 0 으로, 퀴즈 모델만 막히면 quizBlocked 만 true`() {
        usage.blockModel(props.quizModel)
        val j = get("/api/ai/usage").json()
        assertThat(j["used"].asInt()).isEqualTo(0)
        assertThat(j["regenUsed"].asInt()).isEqualTo(0)
        assertThat(j["summaryBlocked"].asBoolean()).isFalse()
        assertThat(j["quizBlocked"].asBoolean()).isTrue()
        assertThat(j["blocked"].asBoolean()).isFalse()
        assertThat(j["blockedReason"].asText()).isEqualTo("PROVIDER")
    }

    @Test
    fun `AI_LIMIT_REACHED 오류는 meta 에 reason 과 resetAt 을 준다`() {
        jdbc.update("insert into ai_usage_day values (?, ?, 0)", Date.valueOf(LocalDate.parse("2026-12-07")), props.dailyLimit)
        val e = runCatching { usage.checkAvailable(props.summaryModel) }.exceptionOrNull() as com.studynote.common.ApiException
        assertThat(e.status).isEqualTo(HttpStatus.TOO_MANY_REQUESTS)
        // 직렬화 형태: resetAt 은 UTC ISO 문자열
        val json = mapper.readTree(mapper.writeValueAsString(e.meta))
        assertThat(json["reason"].asText()).isEqualTo("DAILY")
        assertThat(json["resetAt"].asText()).isEqualTo("2026-12-08T08:00:00Z")
    }

    @Test
    fun `로그인하지 않으면 401 UNAUTHENTICATED`() {
        val res = client().get("/api/ai/usage")
        assertThat(res.statusCode).isEqualTo(HttpStatus.UNAUTHORIZED)
        assertThat(res.body).contains("\"code\":\"UNAUTHENTICATED\"")
    }
}
