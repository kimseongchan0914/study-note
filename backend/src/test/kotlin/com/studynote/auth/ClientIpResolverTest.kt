package com.studynote.auth

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.mock.web.MockHttpServletRequest

class ClientIpResolverTest {
    private val resolver = ClientIpResolver()

    private fun request(vararg xff: String) =
        MockHttpServletRequest().apply {
            remoteAddr = "10.1.2.3"
            xff.forEach { addHeader("X-Forwarded-For", it) }
        }

    @Test
    fun `헤더가 없으면 remoteAddr`() {
        assertThat(resolver.resolve(request())).isEqualTo("10.1.2.3")
    }

    @Test
    fun `맨 오른쪽 값을 쓰고 클라이언트가 넣은 왼쪽 값은 무시한다`() {
        assertThat(resolver.resolve(request("6.6.6.6"))).isEqualTo("6.6.6.6")
        assertThat(resolver.resolve(request("1.1.1.1, 6.6.6.6"))).isEqualTo("6.6.6.6")
        assertThat(resolver.resolve(request("spoofed, 2.2.2.2,  203.0.113.9 "))).isEqualTo("203.0.113.9")
    }

    @Test
    fun `헤더가 여러 줄이면 마지막 줄의 맨 오른쪽 값`() {
        assertThat(resolver.resolve(request("1.1.1.1", "2.2.2.2, 3.3.3.3"))).isEqualTo("3.3.3.3")
    }

    @Test
    fun `맨 오른쪽이 비어 있으면 왼쪽 값으로 물러나지 않고 remoteAddr`() {
        assertThat(resolver.resolve(request("1.1.1.1, "))).isEqualTo("10.1.2.3")
        assertThat(resolver.resolve(request(""))).isEqualTo("10.1.2.3")
    }

    @Test
    fun `CF-Connecting-IP 가 있으면 X-Forwarded-For 보다 먼저 쓴다(Render 앞단 Cloudflare)`() {
        // Render 실제 모양: <위조값>, <실제 IP>, <Cloudflare IP>, <10.x 내부 IP>
        val req = request("192.0.2.44, 81.107.0.110, 172.71.1.2, 10.200.3.4").apply { addHeader("CF-Connecting-IP", " 81.107.0.110 ") }
        assertThat(resolver.resolve(req)).isEqualTo("81.107.0.110")
        val v6 = request().apply { addHeader("CF-Connecting-IP", "2001:db8::1") }
        assertThat(resolver.resolve(v6)).isEqualTo("2001:db8::1")
    }

    @Test
    fun `CF-Connecting-IP 가 비었거나 여러 값이면 무시하고 기존 규칙`() {
        val blank = request("1.1.1.1, 6.6.6.6").apply { addHeader("CF-Connecting-IP", " ") }
        assertThat(resolver.resolve(blank)).isEqualTo("6.6.6.6")
        val multi = request().apply { addHeader("CF-Connecting-IP", "1.1.1.1, 2.2.2.2") }
        assertThat(resolver.resolve(multi)).isEqualTo("10.1.2.3")
    }
}
