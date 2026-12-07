package com.studynote.common

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.studynote.ApiClient
import com.studynote.IntegrationTest
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity

@ExtendWith(OutputCaptureExtension::class)
class ErrorFormatTest : IntegrationTest() {
    @Autowired
    lateinit var mapper: ObjectMapper

    private lateinit var client: ApiClient

    @BeforeEach
    fun login() {
        client = loggedInClient()
    }

    @Test
    fun `없는 API 경로는 404 NOT_FOUND`() {
        val res = get("/api/does-not-exist")
        assertError(res, HttpStatus.NOT_FOUND, "NOT_FOUND")
    }

    @Test
    fun `ApiException 은 code 의 상태와 형식으로 나간다`() {
        assertError(get("/api/_probe/items/1"), HttpStatus.NOT_FOUND, "NOT_FOUND")

        val tooLong = assertError(get("/api/_probe/too-long"), HttpStatus.BAD_REQUEST, "NOTE_TOO_LONG")
        assertThat(tooLong["meta"]["length"].asInt()).isEqualTo(20512)
        assertThat(tooLong["meta"]["max"].asInt()).isEqualTo(20000)
        assertThat(tooLong["fields"].isNull).isTrue()
    }

    @Test
    fun `본문 검증 실패는 400 VALIDATION 과 fields`() {
        val err = assertError(post("/api/_probe/validate", """{"title":" ","body":"123456"}"""), HttpStatus.BAD_REQUEST, "VALIDATION")
        assertThat(err["fields"]["title"].asText()).isEqualTo("필수 항목")
        assertThat(err["fields"]["body"].asText()).isEqualTo("5자 이하")
    }

    @Test
    fun `읽을 수 없는 본문과 타입 불일치도 400 VALIDATION`() {
        assertError(post("/api/_probe/validate", "{not json"), HttpStatus.BAD_REQUEST, "VALIDATION")
        val err = assertError(get("/api/_probe/items/abc"), HttpStatus.BAD_REQUEST, "VALIDATION")
        assertThat(err["fields"]["id"].isTextual).isTrue()
    }

    @Test
    fun `지원하지 않는 메서드는 405 METHOD_NOT_ALLOWED`() {
        val res = client.exchange(HttpMethod.DELETE, "/api/_probe/validate")
        assertError(res, HttpStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED")
        assertThat(res.headers.allow).contains(HttpMethod.POST)
    }

    @Test
    fun `JSON 이 아닌 본문은 415 UNSUPPORTED_MEDIA_TYPE`() {
        val headers = HttpHeaders().apply { contentType = MediaType.TEXT_PLAIN }
        val res = client.exchange(HttpMethod.POST, "/api/_probe/validate", "title=x", headers = headers)
        assertError(res, HttpStatus.UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_MEDIA_TYPE")
    }

    @Test
    fun `ResponseStatusException 은 상태를 지키고 4xx 는 맞는 코드, 5xx 만 INTERNAL`() {
        val cases =
            mapOf(
                400 to "VALIDATION",
                404 to "NOT_FOUND",
                405 to "METHOD_NOT_ALLOWED",
                409 to "VALIDATION",
                415 to "UNSUPPORTED_MEDIA_TYPE",
                503 to "INTERNAL",
            )
        for ((status, code) in cases) {
            val res = get("/api/_probe/status/$status")
            assertError(res, HttpStatus.valueOf(status), code)
            assertThat(res.body).doesNotContain(ErrorProbeController.SECRET)
        }
    }

    @Test
    fun `상태를 가진 다른 Spring 예외(필수 헤더 없음)도 500 이 아니라 400 VALIDATION`() {
        assertError(get("/api/_probe/header"), HttpStatus.BAD_REQUEST, "VALIDATION")
    }

    @Test
    fun `예상 못한 예외는 500 INTERNAL 이고 메시지는 응답·로그에 남지 않는다`(output: CapturedOutput) {
        val res = get("/api/_probe/boom")
        val err = assertError(res, HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL")
        assertThat(res.body).doesNotContain(ErrorProbeController.SECRET)
        assertThat(err["message"].asText()).isEqualTo(ErrorCode.INTERNAL.defaultMessage)

        assertThat(output.all).contains("Unhandled exception: GET /api/_probe/boom")
        assertThat(output.all).contains("java.lang.IllegalStateException")
        assertThat(output.all).doesNotContain(ErrorProbeController.SECRET)
    }

    private fun get(path: String) = client.get(path)

    private fun post(
        path: String,
        body: String,
    ) = client.post(path, body)

    private fun assertError(
        res: ResponseEntity<String>,
        status: HttpStatus,
        code: String,
    ): JsonNode {
        assertThat(res.statusCode).isEqualTo(status)
        assertThat(res.headers.contentType?.isCompatibleWith(MediaType.APPLICATION_JSON)).isTrue()
        val root = mapper.readTree(res.body)
        assertThat(root.fieldNames().asSequence().toList()).containsExactly("error")
        val err = root["error"]
        assertThat(err.fieldNames().asSequence().toList()).containsExactlyInAnyOrder("code", "message", "fields", "meta")
        assertThat(err["code"].asText()).isEqualTo(code)
        assertThat(err["message"].asText()).isNotBlank()
        assertThat(err["meta"].isObject).isTrue()
        return err
    }
}
