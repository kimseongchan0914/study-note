package com.studynote.auth

import com.studynote.common.ApiException
import com.studynote.common.ErrorCode
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import jakarta.validation.Valid
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Size
import org.springframework.security.authentication.AnonymousAuthenticationToken
import org.springframework.security.authentication.AuthenticationManager
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.Authentication
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.security.web.csrf.CsrfToken
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

/** docs/API.md §2. 로그아웃(POST /api/auth/logout → 204)은 [SecurityConfig]의 logout 설정이 처리한다. */
@RestController
@RequestMapping("/api/auth")
class AuthController(
    private val authenticationManager: AuthenticationManager,
    private val securityContextRepository: SecurityContextRepository,
    private val loginSessionStrategy: SessionAuthenticationStrategy,
    private val loginAttempts: LoginAttemptService,
    private val clientIpResolver: ClientIpResolver,
) {
    data class LoginRequest(
        @field:NotBlank(message = "필수 항목") @field:Size(max = 100, message = "100자 이하") val username: String?,
        @field:NotBlank(message = "필수 항목") @field:Size(max = 200, message = "200자 이하") val password: String?,
    ) {
        override fun toString() = "LoginRequest(username=$username, password=***)"
    }

    data class MeResponse(
        val username: String,
    )

    @PostMapping("/login")
    fun login(
        @Valid @RequestBody body: LoginRequest,
        request: HttpServletRequest,
        response: HttpServletResponse,
    ): MeResponse {
        val ip = clientIpResolver.resolve(request)
        val authentication =
            loginAttempts.attempt(ip) {
                authenticationManager.authenticate(
                    UsernamePasswordAuthenticationToken.unauthenticated(body.username!!, body.password!!),
                )
            }

        loginSessionStrategy.onAuthentication(authentication, request, response)
        val context = SecurityContextHolder.createEmptyContext().apply { this.authentication = authentication }
        SecurityContextHolder.setContext(context)
        securityContextRepository.saveContext(context, request, response)
        // CSRF 토큰이 교체됐으므로 새 토큰을 바로 쿠키로 내려준다(다음 POST 가 바로 쓸 수 있게).
        (request.getAttribute(CsrfToken::class.java.name) as? CsrfToken)?.token

        return MeResponse(authentication.name)
    }

    @GetMapping("/me")
    fun me(authentication: Authentication?): MeResponse {
        if (authentication == null || authentication is AnonymousAuthenticationToken || !authentication.isAuthenticated) {
            throw ApiException(ErrorCode.UNAUTHENTICATED)
        }
        return MeResponse(authentication.name)
    }
}
