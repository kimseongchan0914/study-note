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
}
