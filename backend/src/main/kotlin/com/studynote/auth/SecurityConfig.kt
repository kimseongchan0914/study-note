package com.studynote.auth

import com.studynote.common.ErrorCode
import com.studynote.common.ErrorResponseWriter
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpStatus
import org.springframework.security.authentication.AuthenticationManager
import org.springframework.security.authentication.ProviderManager
import org.springframework.security.authentication.dao.DaoAuthenticationProvider
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity
import org.springframework.security.config.annotation.web.invoke
import org.springframework.security.core.userdetails.User
import org.springframework.security.core.userdetails.UserDetailsService
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.security.provisioning.InMemoryUserDetailsManager
import org.springframework.security.web.AuthenticationEntryPoint
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.access.AccessDeniedHandler
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler
import org.springframework.security.web.authentication.logout.LogoutSuccessHandler
import org.springframework.security.web.authentication.session.ChangeSessionIdAuthenticationStrategy
import org.springframework.security.web.authentication.session.CompositeSessionAuthenticationStrategy
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy
import org.springframework.security.web.context.HttpSessionSecurityContextRepository
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.security.web.csrf.CookieCsrfTokenRepository
import org.springframework.security.web.csrf.CsrfAuthenticationStrategy
import org.springframework.security.web.csrf.CsrfException
import org.springframework.security.web.csrf.CsrfFilter
import org.springframework.security.web.csrf.CsrfTokenRepository
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler
import org.springframework.security.web.savedrequest.NullRequestCache

/**
 * 로그인·CSRF·세션(ARCH 5장, 7장, 9장).
 * - 폼 로그인·HTTP Basic 은 끄고 [AuthController]가 [AuthenticationManager]로 인증한다.
 * - /api 아래 전부 인증 필요(로그인·me·로그아웃 제외). 정적 파일·SPA 경로·`/actuator/health` 는 열려 있다.
 * - 미인증 401 UNAUTHENTICATED, CSRF 실패 403 CSRF_INVALID, 그 외 403 FORBIDDEN 을 모두 API.md §1 JSON 으로(리다이렉트 없음).
 */
@Configuration(proxyBeanMethods = false)
@EnableWebSecurity
@EnableConfigurationProperties(AuthProperties::class)
class SecurityConfig {
    @Bean
    fun passwordEncoder(): PasswordEncoder = BCryptPasswordEncoder()

    @Bean
    fun userDetailsService(props: AuthProperties): UserDetailsService =
        InMemoryUserDetailsManager(
            User
                .withUsername(props.owner.username)
                .password(props.owner.passwordHash)
                .roles("OWNER")
                .build(),
        )

    @Bean
    fun authenticationManager(
        userDetailsService: UserDetailsService,
        passwordEncoder: PasswordEncoder,
    ): AuthenticationManager =
        ProviderManager(
            DaoAuthenticationProvider(userDetailsService).apply { setPasswordEncoder(passwordEncoder) },
        )

    @Bean
    fun securityContextRepository(): SecurityContextRepository = HttpSessionSecurityContextRepository()

    /**
     * 쿠키 XSRF-TOKEN(httpOnly=false)에 토큰을 두고, 프론트는 그 값을 X-XSRF-TOKEN 헤더로 그대로 보낸다.
     * 프록시 뒤에서는 request.isSecure 가 false 라 Secure 는 APP_COOKIE_SECURE 로 정한다.
     */
    @Bean
    fun csrfTokenRepository(props: AuthProperties): CsrfTokenRepository =
        CookieCsrfTokenRepository.withHttpOnlyFalse().apply {
            setCookieCustomizer { it.secure(props.cookieSecure).sameSite("Lax").path("/") }
        }

    /** 로그인 시: 세션 ID 교체(세션 고정 방지) + CSRF 토큰 교체. */
    @Bean
    fun loginSessionStrategy(csrfTokenRepository: CsrfTokenRepository): SessionAuthenticationStrategy =
        CompositeSessionAuthenticationStrategy(
            listOf(
                ChangeSessionIdAuthenticationStrategy(),
                CsrfAuthenticationStrategy(csrfTokenRepository).apply { setRequestHandler(CsrfTokenRequestAttributeHandler()) },
            ),
        )

    @Bean
    fun securityFilterChain(
        http: HttpSecurity,
        csrfTokenRepository: CsrfTokenRepository,
        securityContextRepository: SecurityContextRepository,
        errorWriter: ErrorResponseWriter,
    ): SecurityFilterChain {
        http {
            csrf {
                this.csrfTokenRepository = csrfTokenRepository
                // BREACH XOR 처리 없이 쿠키 값을 그대로 헤더에 받는다(ARCH 5장, SPA 합의).
                csrfTokenRequestHandler = CsrfTokenRequestAttributeHandler()
            }
            authorizeHttpRequests {
                authorize("/api/auth/login", permitAll)
                authorize("/api/auth/me", permitAll)
                authorize("/api/auth/logout", permitAll)
                authorize("/api/**", authenticated)
                authorize(anyRequest, permitAll)
            }
            formLogin { disable() }
            httpBasic { disable() }
            requestCache { requestCache = NullRequestCache() }
            securityContext { this.securityContextRepository = securityContextRepository }
            exceptionHandling {
                authenticationEntryPoint = AuthenticationEntryPoint { _, response, _ -> errorWriter.write(response, ErrorCode.UNAUTHENTICATED) }
                accessDeniedHandler = AccessDeniedHandler { _, response, e ->
                    errorWriter.write(response, if (e is CsrfException) ErrorCode.CSRF_INVALID else ErrorCode.FORBIDDEN)
                }
            }
            logout {
                logoutUrl = "/api/auth/logout"
                logoutSuccessHandler = logoutSuccessHandler(csrfTokenRepository)
            }
            headers {
                contentSecurityPolicy { policyDirectives = CONTENT_SECURITY_POLICY }
            }
            addFilterAfter<CsrfFilter>(CsrfCookieFilter())
        }
        return http.build()
    }

    /**
     * 204. 로그아웃은 세션을 지우고 CSRF 토큰도 지우는데, 그대로 두면 다음 로그인 POST 가 토큰 없이 나가므로
     * 새 토큰을 바로 발급해 쿠키로 내려준다(먼저 나간 삭제 쿠키보다 뒤에 붙어 브라우저에는 새 값이 남는다).
     */
    private fun logoutSuccessHandler(csrfTokenRepository: CsrfTokenRepository): LogoutSuccessHandler {
        val noContent = HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT)
        return LogoutSuccessHandler { request, response, authentication ->
            csrfTokenRepository.saveToken(csrfTokenRepository.generateToken(request), request, response)
            noContent.onLogoutSuccess(request, response, authentication)
        }
    }

    companion object {
        /** ARCH 9장 값 그대로. */
        const val CONTENT_SECURITY_POLICY =
            "default-src 'self'; script-src 'self'; style-src 'self' https://cdn.jsdelivr.net; " +
                "font-src 'self' https://cdn.jsdelivr.net; img-src 'self' data:; connect-src 'self'; " +
                "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    }
}
