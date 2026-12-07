package com.studynote.auth

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.session.web.http.CookieSerializer
import org.springframework.session.web.http.CookieSerializer.CookieValue
import org.springframework.stereotype.Component
import org.springframework.web.filter.OncePerRequestFilter

/**
 * 세션 만료 14일은 "마지막 사용 기준 연장"(ARCH 5장).
 * 서버 쪽(spring_session.max_inactive_interval)은 Spring Session 이 매 접근마다 연장하지만,
 * SESSION 쿠키는 세션 ID 가 바뀔 때만 다시 쓰여 Max-Age 가 로그인 시점 기준으로 끝난다.
 * 유효한 세션으로 온 /api 요청마다 같은 값으로 쿠키를 다시 써서 브라우저 쪽 만료도 함께 민다.
 * (Spring Session 필터 뒤, Security 필터 뒤에서 돈다. 401·403 으로 끝난 요청이나 로그아웃은 여기까지 오지 않는다.)
 */
@Component
class SessionCookieRefreshFilter(
    private val cookieSerializer: CookieSerializer,
) : OncePerRequestFilter() {
    override fun shouldNotFilter(request: HttpServletRequest): Boolean = !request.requestURI.startsWith("/api/")

    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        if (request.requestedSessionId != null && request.isRequestedSessionIdValid) {
            request.getSession(false)?.let { cookieSerializer.writeCookieValue(CookieValue(request, response, it.id)) }
        }
        filterChain.doFilter(request, response)
    }
}
