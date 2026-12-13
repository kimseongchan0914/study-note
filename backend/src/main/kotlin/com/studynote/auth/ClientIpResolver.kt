package com.studynote.auth

import jakarta.servlet.http.HttpServletRequest
import org.springframework.stereotype.Component

/**
 * 로그인 시도 제한에 쓸 클라이언트 IP(ARCH 5장, DEPLOY.md "프록시 뒤 클라이언트 IP").
 *
 * 1. `CF-Connecting-IP` 가 있으면 그 값. Render 앞단의 Cloudflare 가 실제 접속 IP 한 개로 채우고,
 *    클라이언트가 이 헤더를 직접 넣으면 Cloudflare 가 403 으로 막는다(요청이 앱까지 오지 않음).
 * 2. 없으면 `X-Forwarded-For` 의 **맨 오른쪽 값**(신뢰 프록시 1단 구성용). 왼쪽 값은 클라이언트가 위조할 수 있다.
 *    Render 에서는 X-Forwarded-For 가 `<위조값>, <실제 IP>, <Cloudflare IP>, <10.x 내부 IP>` 처럼 쌓여
 *    맨 오른쪽이 Render 내부 주소라 모든 사람이 같은 키가 된다. 그래서 1번을 먼저 본다.
 * 3. 둘 다 없으면 remoteAddr.
 *
 * server.forward-headers-strategy=none 이라 Spring 이 이 헤더들을 건드리지 않는다.
 */
@Component
class ClientIpResolver {
    fun resolve(request: HttpServletRequest): String {
        // CF-Connecting-IP 는 IP 한 개다. 쉼표가 섞였거나 비어 있으면 믿지 않고 다음 규칙으로.
        val cf = request.getHeader(CF_HEADER)?.trim()
        if (!cf.isNullOrEmpty() && !cf.contains(',') && cf.length <= MAX_IP_LENGTH) return cf
        // 헤더가 여러 줄이면 마지막 줄, 그 안에서 마지막 쉼표 뒤 값. 비어 있으면 왼쪽 값으로 물러나지 않고 remoteAddr.
        val lastHeader = request.getHeaders(HEADER)?.toList()?.lastOrNull()
        val rightmost = lastHeader?.substringAfterLast(',')?.trim()
        return if (rightmost.isNullOrEmpty()) request.remoteAddr else rightmost
    }

    companion object {
        const val HEADER = "X-Forwarded-For"
        const val CF_HEADER = "CF-Connecting-IP"

        /** IPv6 최대 길이(45) 넉넉히. 이보다 길면 IP 가 아니다. */
        private const val MAX_IP_LENGTH = 64
    }
}
