package com.studynote.ai

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.boot.test.context.runner.ApplicationContextRunner
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

/** AI_PROVIDER 로 AiClient 구현이 하나만 빈이 된다(기본 fake, gemini 일 때만 GeminiAiClient). */
class AiProviderSelectionTest {
    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(AiProperties::class, GeminiProperties::class)
    class Config {
        @Bean
        fun objectMapper() = jacksonObjectMapper()
    }

    private val runner =
        ApplicationContextRunner()
            .withUserConfiguration(Config::class.java, FakeAiClient::class.java, GeminiAiClient::class.java)

    @Test
    fun `기본은 FakeAiClient`() {
        runner.run { ctx ->
            assertThat(ctx).hasSingleBean(AiClient::class.java)
            assertThat(ctx.getBean(AiClient::class.java)).isInstanceOf(FakeAiClient::class.java)
        }
    }

    @Test
    fun `ai provider = gemini 이면 GeminiAiClient, 모델 이름은 설정값`() {
        runner
            .withPropertyValues("ai.provider=gemini", "ai.gemini.api-key=k", "ai.summary-model=my-model")
            .run { ctx ->
                assertThat(ctx).hasSingleBean(AiClient::class.java)
                assertThat(ctx.getBean(AiClient::class.java)).isInstanceOf(GeminiAiClient::class.java)
                assertThat(ctx.getBean(AiProperties::class.java).summaryModel).isEqualTo("my-model")
            }
    }

    @Test
    fun `gemini 인데 키가 없으면 앱이 뜨지 않는다`() {
        runner.withPropertyValues("ai.provider=gemini").run { ctx ->
            assertThat(ctx).hasFailed()
            assertThat(ctx.startupFailure).rootCause().hasMessageContaining("GEMINI_API_KEY")
        }
    }
}
