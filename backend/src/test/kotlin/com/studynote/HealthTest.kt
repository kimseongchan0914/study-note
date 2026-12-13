package com.studynote

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus

class HealthTest : IntegrationTest() {
    @Test
    fun `actuator health 는 UP`() {
        val res = rest.getForEntity("/actuator/health", String::class.java)
        assertThat(res.statusCode).isEqualTo(HttpStatus.OK)
        // probes 를 켜면 그룹 이름(liveness·readiness)만 함께 나온다. 구성 요소 상세(DB 등)는 내보내지 않는다.
        assertThat(res.body).isEqualTo("""{"status":"UP","groups":["liveness","readiness"]}""")
    }

    @Test
    fun `health 외 actuator 엔드포인트는 노출하지 않는다`() {
        assertThat(rest.getForEntity("/actuator", String::class.java).statusCode).isEqualTo(HttpStatus.NOT_FOUND)
        assertThat(rest.getForEntity("/actuator/info", String::class.java).statusCode).isEqualTo(HttpStatus.NOT_FOUND)
    }

    @Test
    fun `liveness 도 UP (Render 헬스 체크 경로)`() {
        val res = rest.getForEntity("/actuator/health/liveness", String::class.java)
        assertThat(res.statusCode).isEqualTo(HttpStatus.OK)
        assertThat(res.body).isEqualTo("""{"status":"UP"}""")
    }

    @Test
    fun `liveness 는 로그인 없이 열리고 쿠키를 만들지 않는다`() {
        val c = client()
        assertThat(c.get("/actuator/health/liveness").statusCode).isEqualTo(HttpStatus.OK)
        assertThat(c.lastSetCookies.filter { it.startsWith("SESSION=") }).isEmpty()
    }
}
