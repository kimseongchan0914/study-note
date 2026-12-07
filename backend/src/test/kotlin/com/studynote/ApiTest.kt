package com.studynote

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.persistence.EntityManagerFactory
import org.hibernate.SessionFactory
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.security.test.context.support.WithMockUser
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf
import org.springframework.test.context.TestPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders

/**
 * MockMvc 로 API 를 부르는 통합 테스트 베이스(실제 PostgreSQL). [IntegrationTest]의 오너 계정·시계 설정을 그대로 쓴다.
 *
 * 인증: 클래스에 `@WithMockUser`(오너)를 붙여 모든 요청이 로그인 상태로 나가고, POST·PUT·DELETE 는 [send]에서 `csrf()`를 붙인다.
 * 실제 세션 로그인·CSRF 쿠키 흐름은 B2 테스트(AuthIntegrationTest)와 NoteSecurityTest 가 [client]로 확인한다.
 * Hibernate 통계를 켜 두어 [countStatements] 로 요청 하나의 쿼리 수를 셀 수 있다(N+1 검증).
 */
@AutoConfigureMockMvc
@TestPropertySource(
    properties = [
        "spring.jpa.properties.hibernate.generate_statistics=true",
        "logging.level.org.hibernate.engine.internal.StatisticalLoggingSessionEventListener=WARN",
    ],
)
@WithMockUser(username = ApiClient.OWNER_USERNAME)
abstract class ApiTest : IntegrationTest() {
    @Autowired
    lateinit var mvc: MockMvc

    @Autowired
    lateinit var mapper: ObjectMapper

    @Autowired
    lateinit var jdbc: JdbcTemplate

    @Autowired
    lateinit var emf: EntityManagerFactory

    /** 모든 요청이 여기를 지난다. 상태를 바꾸는 요청(POST·PUT·DELETE)은 [withCsrf]=true 로 CSRF 토큰을 붙인다. */
    fun send(
        request: MockHttpServletRequestBuilder,
        withCsrf: Boolean = false,
    ): MvcResult {
        if (withCsrf) request.with(csrf())
        return mvc.perform(request).andReturn()
    }

    fun get(path: String) = send(MockMvcRequestBuilders.get(path))

    fun post(
        path: String,
        json: Any,
    ) = send(MockMvcRequestBuilders.post(path).contentType(MediaType.APPLICATION_JSON).content(toJson(json)), withCsrf = true)

    fun put(
        path: String,
        json: Any,
    ) = send(MockMvcRequestBuilders.put(path).contentType(MediaType.APPLICATION_JSON).content(toJson(json)), withCsrf = true)

    fun delete(path: String) = send(MockMvcRequestBuilders.delete(path), withCsrf = true)

    fun MvcResult.json(): JsonNode = mapper.readTree(response.getContentAsString(Charsets.UTF_8))

    val MvcResult.status: Int get() = response.status

    /** [block] 동안 Hibernate 가 준비한 JDBC 문장 수 */
    fun countStatements(block: () -> Unit): Long {
        val stats = emf.unwrap(SessionFactory::class.java).statistics
        stats.clear()
        block()
        return stats.prepareStatementCount
    }

    fun toJson(v: Any): String = v as? String ?: mapper.writeValueAsString(v)
}
