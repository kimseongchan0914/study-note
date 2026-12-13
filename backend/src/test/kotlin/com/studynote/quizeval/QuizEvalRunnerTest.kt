package com.studynote.quizeval

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.studynote.ClockSleeper
import com.studynote.MutableClock
import com.studynote.ai.FakeAiClient
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.core.io.ClassPathResource
import java.io.ByteArrayOutputStream
import java.io.PrintStream
import java.nio.file.Files
import java.nio.file.Path
import java.time.Duration
import java.time.Instant

/**
 * 평가셋 실행기(evalQuiz) 전체 흐름 — 키·네트워크 없이 FakeAiClient 로. 스프링 컨텍스트·DB 없음.
 * 예시 노트는 test resources(quizeval/example-*.md, 지어낸 학습 내용)를 임시 폴더에 복사해 쓴다.
 */
class QuizEvalRunnerTest {
    @TempDir lateinit var tmp: Path

    private val fakeKey = "test-key-not-real-0000"
    private val clock = MutableClock().apply { setTo(Instant.parse("2026-12-12T00:00:00Z")) }
    private val sleeper = ClockSleeper(clock)
    private val fake = FakeAiClient()
    private val output = ByteArrayOutputStream()

    private fun notesDir(): Path {
        val dir = Files.createDirectories(tmp.resolve("notes"))
        listOf("example-long.md", "example-short.md").forEach { name ->
            ClassPathResource("quizeval/$name").inputStream.use { Files.copy(it, dir.resolve(name)) }
        }
        Files.writeString(dir.resolve("ignored.txt"), "md 가 아니면 읽지 않는다")
        return dir
    }

    private fun run(
        env: Map<String, String>,
        limit: Int? = null,
    ): Int =
        EvalQuiz.run(
            EvalQuiz.Options(notesDir(), tmp.resolve("out"), limit),
            env,
            PrintStream(output, true, Charsets.UTF_8),
            clock,
            sleeper,
        ) { _, key, _ ->
            assertThat(key).isEqualTo(fakeKey)
            fake
        }

    @Test
    fun `키가 없으면 안내 문구만 찍고 호출 없이 끝난다`() {
        val code = run(mapOf("GEMINI_API_KEY" to "  "))

        assertThat(code).isZero()
        assertThat(output.toString(Charsets.UTF_8)).contains("GEMINI_API_KEY", "호출하지 않고")
        assertThat(fake.calls).isZero()
        assertThat(tmp.resolve("out")).doesNotExist()
    }

    @Test
    fun `노트마다 앱과 같은 재시도 규칙으로 만들고 report 를 쓴다`() {
        // 이름순: example-long(5문항) → example-short(3문항)
        fake.failNext(FakeAiClient.Mode.QUIZ_BAD_FORMAT, FakeAiClient.Mode.TEMPORARY) // long: 형식 실패 → 재시도(게이트 백오프 1회 포함)
        fake.failNext(FakeAiClient.Mode.SUCCESS)
        fake.badEvidenceNext(1) // short: q1 근거 실패 → 재요청
        // short 재요청은 성공(계획 소진 → SUCCESS)

        val code = run(mapOf("GEMINI_API_KEY" to fakeKey, "AI_MIN_INTERVAL_MS" to "1000"))

        assertThat(code).isZero()
        val out = tmp.resolve("out")
        val json = Files.readString(out.resolve("report.json"))
        val md = Files.readString(out.resolve("report.md"))
        assertThat(json + md + output.toString(Charsets.UTF_8)).doesNotContain(fakeKey)

        val report = jacksonObjectMapper().readTree(json)
        assertThat(report["minIntervalMs"].asLong()).isEqualTo(4_000) // 1000 을 줘도 4초 아래로 내려가지 않는다
        val notes = report["notes"]
        assertThat(notes.map { it["file"].asText() }).containsExactly("example-long.md", "example-short.md")

        val long = notes[0]
        assertThat(long["status"].asText()).isEqualTo("READY")
        assertThat(long["formatPassed"].asBoolean()).isTrue()
        assertThat(long["formatFirstPassed"].asBoolean()).isFalse() // 처음 생성은 형식 실패
        assertThat(long["evidencePassed"].asInt()).isEqualTo(5)
        assertThat(long["formatRetries"].asInt()).isEqualTo(1)
        assertThat(long["evidenceRetries"].asInt()).isZero()
        assertThat(long["apiCalls"].asInt()).isEqualTo(3) // 처음 + 형식 재시도(일시 오류 → 게이트 재시도)
        assertThat(long["attempts"].map { it["result"].asText() }).containsExactly("FORMAT_INVALID", "VALID")

        val short = notes[1]
        assertThat(short["status"].asText()).isEqualTo("READY")
        assertThat(short["formatFirstPassed"].asBoolean()).isTrue() // 처음 생성이 형식은 통과(근거만 실패)
        assertThat(short["evidencePassed"].asInt()).isEqualTo(3)
        assertThat(short["evidenceRetries"].asInt()).isEqualTo(1)
        assertThat(short["firstEvidenceFailed"].asInt()).isEqualTo(1)
        assertThat(short["apiCalls"].asInt()).isEqualTo(2)

        val summary = report["summary"]
        assertThat(summary["ready"].asInt()).isEqualTo(2)
        assertThat(summary["formatPassed"].asInt()).isEqualTo(2)
        assertThat(summary["formatFirstPassed"].asInt()).isEqualTo(1)
        assertThat(summary["expectedQuestions"].asInt()).isEqualTo(8)
        assertThat(summary["apiCalls"].asInt()).isEqualTo(5)
        assertThat(fake.calls).isEqualTo(5)

        // 호출 간격: 첫 호출 뒤 모든 호출 전에 4초 이상(백오프는 5초) 기다렸다
        assertThat(sleeper.sleeps).hasSize(4).allMatch { it >= Duration.ofSeconds(4) }

        assertThat(md).contains("# 퀴즈 평가 리포트", "| example-long.md |", "| example-short.md |", "## 문항 검토", "| 형식 첫 통과 노트 / 노트 | 1 / 2 |")
    }

    @Test
    fun `limit 만큼만 돈다`() {
        run(mapOf("GEMINI_API_KEY" to fakeKey), limit = 1)

        val report = jacksonObjectMapper().readTree(tmp.resolve("out/report.json").toFile())
        assertThat(report["notes"]).hasSize(1)
        assertThat(fake.calls).isEqualTo(1)
    }

    @Test
    fun `모델이 429 로 막히면 남은 노트는 호출 없이 실패로 기록한다`() {
        fake.failNext(FakeAiClient.Mode.RATE_LIMITED, FakeAiClient.Mode.RATE_LIMITED)

        run(mapOf("GEMINI_API_KEY" to fakeKey))

        val notes = jacksonObjectMapper().readTree(tmp.resolve("out/report.json").toFile())["notes"]
        assertThat(notes.map { it["failReason"].asText() }).containsOnly("AI_LIMIT_REACHED")
        assertThat(notes[1]["apiCalls"].asInt()).isZero()
        assertThat(fake.calls).isEqualTo(2)
    }
}
