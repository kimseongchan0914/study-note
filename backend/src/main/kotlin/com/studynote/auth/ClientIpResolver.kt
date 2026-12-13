package com.studynote.auth

import jakarta.servlet.http.HttpServletRequest
import org.springframework.stereotype.Component
import java.util.Locale

/**
 * 로그인 시도 제한에 쓸 클라이언트 IP(ARCH 5장, DEPLOY.md "프록시 뒤 클라이언트 IP").
 *
 * 1. `CF-Connecting-IP` 가 IPv4/IPv6 모양이면 그 값. Render 앞단의 Cloudflare 가 실제 접속 IP 한 개로 채우고,
 *    클라이언트가 이 헤더를 직접 넣으면 Cloudflare 가 403 으로 막는다(요청이 앱까지 오지 않음).
 *    모양이 아니면(호스트명, 쉼표·포트·대괄호가 섞인 값 등) 무시하고 2번으로 넘어간다.
 * 2. 없으면 `X-Forwarded-For` 의 **맨 오른쪽 값**(신뢰 프록시 1단 구성용). 왼쪽 값은 클라이언트가 위조할 수 있다.
 *    Render 에서는 X-Forwarded-For 가 `<위조값>, <실제 IP>, <Cloudflare IP>, <10.x 내부 IP>` 처럼 쌓여
 *    맨 오른쪽이 Render 내부 주소라 모든 사람이 같은 키가 된다. 그래서 1번을 먼저 본다.
 * 3. 둘 다 없으면 remoteAddr.
 *
 * 어느 출처든 돌려주는 값은 소문자로 맞춘다(Locale.ROOT). IPv6 는 대소문자만 다른 같은 주소(2001:DB8::1, 2001:db8::1)가
 * 다른 키로 잡히지 않게 하기 위해서다. IPv4 는 바뀌지 않는다. 압축 형식(::, 앞자리 0 생략)은 정규화하지 않는다.
 *
 * server.forward-headers-strategy=none 이라 Spring 이 이 헤더들을 건드리지 않는다.
 */
@Component
class ClientIpResolver {
    fun resolve(request: HttpServletRequest): String = resolveRaw(request).lowercase(Locale.ROOT)

    private fun resolveRaw(request: HttpServletRequest): String {
        // CF-Connecting-IP 는 IP 한 개다. IP 모양이 아니면(비었거나 쉼표·포트·대괄호 섞임 포함) 믿지 않고 다음 규칙으로.
        val cf = request.getHeader(CF_HEADER)?.trim()
        if (cf != null && isIpLiteral(cf)) return cf
        // 헤더가 여러 줄이면 마지막 줄, 그 안에서 마지막 쉼표 뒤 값. 비어 있으면 왼쪽 값으로 물러나지 않고 remoteAddr.
        val lastHeader = request.getHeaders(HEADER)?.toList()?.lastOrNull()
        val rightmost = lastHeader?.substringAfterLast(',')?.trim()
        return if (rightmost.isNullOrEmpty()) request.remoteAddr else rightmost
    }

    companion object {
        const val HEADER = "X-Forwarded-For"
        const val CF_HEADER = "CF-Connecting-IP"

        /** IPv6 문자열 최대 길이(IPv4 꼬리 포함 45). */
        private const val MAX_IPV6_LENGTH = 45

        /** 0~255 옥텟 4개. 앞자리 0(예: 01)은 받지 않는다. */
        private val IPV4 = Regex("^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$")

        /**
         * IP 주소 모양인지 문자만 보고 판단한다. InetAddress 는 호스트명이면 DNS 조회를 하므로 쓰지 않는다.
         * IPv6 의 zone(%eth0)·대괄호·포트는 받지 않는다.
         */
        fun isIpLiteral(value: String): Boolean = IPV4.matches(value) || isIpv6(value)

        private fun isIpv6(s: String): Boolean {
            if (s.length > MAX_IPV6_LENGTH || ':' !in s) return false
            val halves = s.split("::")
            if (halves.size > 2) return false
            val groups = halves.flatMap { if (it.isEmpty()) emptyList() else it.split(':') }
            var count = 0
            for ((i, g) in groups.withIndex()) {
                if (i == groups.lastIndex && '.' in g && s.endsWith(g)) {
                    // ::ffff:1.2.3.4 처럼 마지막 자리에 IPv4 가 오면 16비트 그룹 2개 몫
                    if (!IPV4.matches(g)) return false
                    count += 2
                } else {
                    if (g.length !in 1..4 || !g.all(::isHexDigit)) return false
                    count++
                }
            }
            // :: 는 그룹 1개 이상을 대신한다
            return if (halves.size == 2) count <= 7 else count == 8
        }

        private fun isHexDigit(c: Char) = c in '0'..'9' || c in 'a'..'f' || c in 'A'..'F'
    }
}
