package com.studynote.auth

import jakarta.validation.Valid
import jakarta.validation.constraints.AssertTrue
import jakarta.validation.constraints.NotBlank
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
        val passwordHash: String,
    ) {
        /**
         * 형식 검사를 필드의 @Pattern 으로 두면 기동 실패 메시지(Spring Boot 바인딩 오류)에 **값이 그대로** 찍힌다.
         * 해시 칸에 평문 비밀번호를 잘못 넣으면 그 평문이 로그에 남으므로, 값 대신 true/false 만 보이도록 게터로 검사한다.
         */
        @get:AssertTrue(message = "APP_OWNER_PASSWORD_HASH 는 BCrypt 해시여야 합니다(\$2a\$10\$... 형식, DEPLOY.md 참고)")
        val isPasswordHashBcrypt: Boolean
            get() = passwordHash.isBlank() || BCRYPT.matches(passwordHash)

        override fun toString() = "Owner(username=$username, passwordHash=***)"

        companion object {
            private val BCRYPT = Regex("^\\$2[aby]?\\$\\d{2}\\$.{53}$")
        }
    }
}
