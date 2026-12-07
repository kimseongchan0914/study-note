package com.studynote

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus

class HealthTest : IntegrationTest() {
    @Test
    fun `actuator health 는 UP`() {
        val res = rest.getForEntity("/actuator/health", String::class.java)
        assertThat(res.statusCode).isEqualTo(HttpStatus.OK)
        assertThat(res.body).isEqualTo("""{"status":"UP"}""")
    }

    @Test
    fun `health 외 actuator 엔드포인트는 노출하지 않는다`() {
        assertThat(rest.getForEntity("/actuator", String::class.java).statusCode).isEqualTo(HttpStatus.NOT_FOUND)
        assertThat(rest.getForEntity("/actuator/info", String::class.java).statusCode).isEqualTo(HttpStatus.NOT_FOUND)
    }
}
