package com.studynote.auth

import jakarta.validation.Valid
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.Pattern
import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.validation.annotation.Validated

/**
 * 오너 계정과 쿠키 설정(ARCH 5·8장). 값은 환경변수 APP_OWNER_USERNAME, APP_OWNER_PASSWORD_HASH, APP_COOKIE_SECURE.
 * 계정 값이 비어 있으면 앱이 뜨지 않는다.
 */
@Validated
@ConfigurationProperties(prefix = "app")
data class AuthProperties(
    @field:Valid val owner: Owner,
    val cookieSecure: Boolean = true,
) {
    data class Owner(
        @field:NotBlank(message = "APP_OWNER_USERNAME 이 필요합니다")
        val username: String,
        @field:NotBlank(message = "APP_OWNER_PASSWORD_HASH 가 필요합니다")
        @field:Pattern(regexp = "^\\$2[aby]?\\$\\d{2}\\$.{53}$", message = "APP_OWNER_PASSWORD_HASH 는 BCrypt 해시여야 합니다")
        val passwordHash: String,
    ) {
        override fun toString() = "Owner(username=$username, passwordHash=***)"
    }
}
