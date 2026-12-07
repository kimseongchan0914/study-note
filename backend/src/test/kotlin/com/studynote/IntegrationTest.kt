package com.studynote

import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.client.TestRestTemplate
import org.springframework.context.annotation.Import

/** 실제 PostgreSQL(Testcontainers)로 앱 전체를 띄우는 통합 테스트 베이스. 컨텍스트·컨테이너는 테스트 간 공유된다. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration::class)
abstract class IntegrationTest {
    @Autowired
    lateinit var rest: TestRestTemplate
}
