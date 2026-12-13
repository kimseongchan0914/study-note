package com.studynote.auth

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.boot.autoconfigure.AutoConfigurations
import org.springframework.boot.autoconfigure.validation.ValidationAutoConfiguration
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.boot.test.context.runner.ApplicationContextRunner
import org.springframework.context.annotation.Configuration

class AuthPropertiesTest {
    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(AuthProperties::class)
    class Config

    private val runner =
        ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(ValidationAutoConfiguration::class.java))
            .withUserConfiguration(Config::class.java)

    @Test
    fun `해시 칸에 평문을 잘못 넣으면 뜨지 않지만 그 값은 오류 메시지에 남기지 않는다`() {
        val plain = "my-Plain-Passw0rd-oops"
        runner.withPropertyValues("app.owner.username=owner", "app.owner.password-hash=$plain").run { ctx ->
            assertThat(ctx).hasFailed()
            val messages = generateSequence(ctx.startupFailure) { it.cause }.map { it.toString() }.toList()
            assertThat(messages.joinToString("\n")).contains("BCrypt").doesNotContain(plain)
        }
    }

    @Test
    fun `BCrypt 해시면 뜬다`() {
        val hash = "\$2y\$10\$" + "a".repeat(53)
        runner.withPropertyValues("app.owner.username=owner", "app.owner.password-hash=$hash").run { ctx ->
            assertThat(ctx).hasNotFailed()
            assertThat(ctx.getBean(AuthProperties::class.java).owner.passwordHash).isEqualTo(hash)
        }
    }
}
