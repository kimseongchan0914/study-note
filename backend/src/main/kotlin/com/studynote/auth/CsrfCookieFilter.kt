package com.studynote.auth

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.security.web.csrf.CsrfToken
import org.springframework.web.filter.OncePerRequestFilter

/**
 * CSRF 토큰은 지연 로딩이라 아무도 읽지 않으면 XSRF-TOKEN 쿠키가 내려가지 않는다(ARCH 5장).
 * 매 요청 토큰을 한 번 읽어 쿠키가 없으면 새로 발급되게 한다. GET /api/auth/me(401 이어도)가 프론트가 쿠키를 받는 지점.
 */
class CsrfCookieFilter : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        (request.getAttribute(CsrfToken::class.java.name) as? CsrfToken)?.token
        filterChain.doFilter(request, response)
    }
}
