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

    private fun withCf(cf: String) = request("1.1.1.1, 6.6.6.6").apply { addHeader("CF-Connecting-IP", cf) }

    @Test
    fun `CF-Connecting-IP 정상 IPv4 는 그대로 쓴다`() {
        listOf("81.107.0.110", "0.0.0.0", "255.255.255.255", "10.0.0.1").forEach {
            assertThat(resolver.resolve(withCf(it))).`as`(it).isEqualTo(it)
        }
    }

    @Test
    fun `CF-Connecting-IP 정상 IPv6(축약형 포함)는 소문자로 쓴다`() {
        listOf(
            "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
            "2001:db8::1",
            "::1",
            "::",
            "fe80::",
            "2001:DB8:0:0:8:800:200C:417A",
            "::ffff:192.0.2.128",
            "64:ff9b::192.0.2.33",
        ).forEach {
            assertThat(resolver.resolve(withCf(it))).`as`(it).isEqualTo(it.lowercase())
        }
    }

    @Test
    fun `CF-Connecting-IP 대문자 IPv6 는 소문자로`() {
        assertThat(resolver.resolve(withCf(" 2001:DB8::ABCD "))).isEqualTo("2001:db8::abcd")
    }

    @Test
    fun `X-Forwarded-For 맨 오른쪽 대문자 IPv6 는 소문자로`() {
        assertThat(resolver.resolve(request("1.1.1.1, 2001:DB8::1"))).isEqualTo("2001:db8::1")
    }

    @Test
    fun `remoteAddr 대문자 IPv6 는 소문자로`() {
        val req = MockHttpServletRequest().apply { remoteAddr = "FE80:0:0:0:0:0:0:1" }
        assertThat(resolver.resolve(req)).isEqualTo("fe80:0:0:0:0:0:0:1")
    }

    @Test
    fun `대소문자만 다른 같은 IPv6 는 출처와 상관없이 같은 키`() {
        val keys =
            listOf(
                resolver.resolve(withCf("2001:DB8::Ab1")),
                resolver.resolve(withCf("2001:db8::aB1")),
                resolver.resolve(request("2001:Db8::AB1")),
                resolver.resolve(MockHttpServletRequest().apply { remoteAddr = "2001:DB8::ab1" }),
            )
        assertThat(keys).containsOnly("2001:db8::ab1")
    }

    @Test
    fun `IPv4 는 소문자 정규화로 바뀌지 않는다`() {
        assertThat(resolver.resolve(withCf("203.0.113.9"))).isEqualTo("203.0.113.9")
        assertThat(resolver.resolve(request("203.0.113.9"))).isEqualTo("203.0.113.9")
        assertThat(resolver.resolve(MockHttpServletRequest().apply { remoteAddr = "203.0.113.9" })).isEqualTo("203.0.113.9")
    }

    @Test
    fun `CF-Connecting-IP 앞뒤 공백은 잘라서 쓴다`() {
        assertThat(resolver.resolve(withCf("  2001:db8::1\t"))).isEqualTo("2001:db8::1")
    }

    @Test
    fun `CF-Connecting-IP 가 IP 모양이 아니면 무시하고 X-Forwarded-For 맨 오른쪽`() {
        listOf(
            "example.com",
            "localhost",
            "<script>alert(1)</script>",
            "1.1.1.1; DROP TABLE users",
            "256.1.1.1",
            "1.2.3.999",
            "1.2.3",
            "1.2.3.4.5",
            "01.2.3.4",
            "1.2.3.4:8080",
            "[2001:db8::1]",
            "[2001:db8::1]:443",
            "2001:db8::1%eth0",
            "1.1.1.1, 2.2.2.2",
            "1::2::3",
            "1:2:3:4:5:6:7:8:9",
            "1:2:3:4:5:6:7",
            "12345::1",
            "g::1",
            ":1:2:3:4:5:6:7",
            "1.2.3.4::",
            "::ffff:999.0.0.1",
            "１.２.３.４",
        ).forEach {
            assertThat(resolver.resolve(withCf(it))).`as`(it).isEqualTo("6.6.6.6")
        }
    }

    @Test
    fun `CF-Connecting-IP 가 쓰레기 값이고 X-Forwarded-For 도 없으면 remoteAddr`() {
        val req = request().apply { addHeader("CF-Connecting-IP", "evil.example") }
        assertThat(resolver.resolve(req)).isEqualTo("10.1.2.3")
    }

    @Test
    fun `CF-Connecting-IP 가 빈 값이나 공백이면 기존 규칙`() {
        assertThat(resolver.resolve(withCf(""))).isEqualTo("6.6.6.6")
        assertThat(resolver.resolve(withCf("   "))).isEqualTo("6.6.6.6")
        val noXff = request().apply { addHeader("CF-Connecting-IP", "") }
        assertThat(resolver.resolve(noXff)).isEqualTo("10.1.2.3")
    }
}
