package com.studynote

import com.studynote.auth.LoginAttemptService
import org.junit.jupiter.api.BeforeEach
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.client.TestRestTemplate
import org.springframework.context.annotation.Import
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource

/** 실제 PostgreSQL(Testcontainers)로 앱 전체를 띄우는 통합 테스트 베이스. 컨텍스트·컨테이너는 테스트 간 공유된다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration::class, TestClockConfiguration::class)
abstract class IntegrationTest {
    @Autowired
    lateinit var rest: TestRestTemplate

    @Autowired
    lateinit var clock: MutableClock

    @Autowired
    lateinit var loginAttempts: LoginAttemptService

    @BeforeEach
    fun resetAuthState() {
        clock.reset()
        loginAttempts.reset()
    }

    /** 쿠키를 들고 다니는 새 클라이언트(로그인 전). */
    fun client(forwardedFor: String? = null) = ApiClient(rest, forwardedFor)

    /** 오너로 로그인한 클라이언트. */
    fun loggedInClient() = client().loggedIn()

    companion object {
        @JvmStatic
        @DynamicPropertySource
        fun ownerAccount(registry: DynamicPropertyRegistry) {
            // 운영과 같은 환경변수 이름으로 준다. 해시는 테스트 속도를 위해 cost 4.
            registry.add("APP_OWNER_USERNAME") { ApiClient.OWNER_USERNAME }
            registry.add("APP_OWNER_PASSWORD_HASH") { BCryptPasswordEncoder(4).encode(ApiClient.OWNER_PASSWORD) }
            registry.add("APP_COOKIE_SECURE") { "false" }
            // AI 워커 틱은 테스트가 직접 부른다(@Scheduled 끔). 제공자는 fake.
            registry.add("ai.worker.enabled") { "false" }
            registry.add("AI_PROVIDER") { "fake" }
        }
    }
}
