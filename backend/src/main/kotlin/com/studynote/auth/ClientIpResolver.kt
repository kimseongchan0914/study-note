package com.studynote.auth

import jakarta.servlet.http.HttpServletRequest
import org.springframework.stereotype.Component

/**
 * 로그인 시도 제한에 쓸 클라이언트 IP(ARCH 5장).
 * Render 프록시가 덧붙인 X-Forwarded-For 의 **맨 오른쪽 값**만 믿는다(신뢰 프록시 1단).
 * 왼쪽 값은 클라이언트가 마음대로 넣을 수 있으므로 쓰지 않는다. 헤더가 없으면 remoteAddr.
 * server.forward-headers-strategy=none 이라 Spring 이 이 헤더를 건드리지 않는다.
 */
@Component
class ClientIpResolver {
    fun resolve(request: HttpServletRequest): String {
        // 헤더가 여러 줄이면 마지막 줄, 그 안에서 마지막 쉼표 뒤 값. 비어 있으면 왼쪽 값으로 물러나지 않고 remoteAddr.
        val lastHeader = request.getHeaders(HEADER)?.toList()?.lastOrNull()
        val rightmost = lastHeader?.substringAfterLast(',')?.trim()
        return if (rightmost.isNullOrEmpty()) request.remoteAddr else rightmost
    }

    companion object {
        const val HEADER = "X-Forwarded-For"
    }
}
