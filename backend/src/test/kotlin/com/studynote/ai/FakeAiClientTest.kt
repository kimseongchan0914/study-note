package com.studynote.ai

import com.studynote.common.PlainText
import com.studynote.quiz.QuizValidation
import com.studynote.quiz.QuizValidator
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test

class FakeAiClientTest {
    private val body =
        """
        # 영속성 컨텍스트
        엔티티를 **영구 저장**하는 환경이며 1차 캐시를 가진다. 같은 트랜잭션에서는 같은 엔티티 인스턴스를 돌려준다.
        - 변경 감지는 플러시 시점에 스냅샷과 비교해서 동작한다.
        """.trimIndent()

    @Test
    fun `요약은 본문 앞 문장 3줄, 모자라면 고정 문장으로 채운다`() {
        val fake = FakeAiClient()
        val lines = (fake.summarize(body) as AiResult.Success).value.lines
        assertThat(lines).hasSize(3)
        assertThat(lines[0]).startsWith("영속성 컨텍스트 엔티티를 영구 저장하는")

        val short = (fake.summarize("짧음") as AiResult.Success).value.lines
        assertThat(short).hasSize(3).first().isEqualTo("짧음")
    }

    @Test
    fun `퀴즈는 count 개, keep 을 앞에 유지하고 근거는 정규화 본문의 20자 이상 부분 문자열`() {
        val fake = FakeAiClient()
        val kept = Question("유지할 문항", listOf("a", "b", "c", "d"), 2, "해설", "근거")
        val qs = (fake.generateQuiz(body, 5, listOf(kept)) as AiResult.Success).value.questions
        assertThat(qs).hasSize(5)
        assertThat(qs[0]).isEqualTo(kept)
        val plain = PlainText.normalize(body)
        qs.drop(1).forEach {
            assertThat(it.evidence.length).isGreaterThanOrEqualTo(20)
            assertThat(plain).contains(it.evidence)
            assertThat(it.options).hasSize(4).doesNotHaveDuplicates()
            assertThat(it.answerIndex).isBetween(0, 3)
        }
    }

    @Test
    fun `failNext 로 실패 모드를 순서대로 주입하고 다 쓰면 성공으로 돌아온다`() {
        val fake = FakeAiClient()
        fake.failNext(FakeAiClient.Mode.RATE_LIMITED, FakeAiClient.Mode.CONFIG_ERROR, FakeAiClient.Mode.TIMEOUT, FakeAiClient.Mode.INVALID_OUTPUT)
        assertThat(fake.summarize(body)).isEqualTo(AiResult.RateLimited)
        assertThat(fake.summarize(body)).isEqualTo(AiResult.ConfigError)
        assertThat(fake.generateQuiz(body, 3, emptyList())).isEqualTo(AiResult.Temporary)
        assertThat(fake.summarize(body)).isInstanceOf(AiResult.InvalidOutput::class.java)
        assertThat(fake.summarize(body)).isInstanceOf(AiResult.Success::class.java)
        assertThat(fake.calls).isEqualTo(5)
        assertThat(FailReason.of(AiResult.RateLimited)).isEqualTo(FailReason.AI_LIMIT_REACHED)
        assertThat(FailReason.of(AiResult.Temporary)).isEqualTo(FailReason.AI_TEMPORARY)
    }

    @Test
    fun `기본 퀴즈는 검증기를 통과한다`() {
        val qs = (FakeAiClient().generateQuiz(body, 3, emptyList()) as AiResult.Success).value.questions
        assertThat(QuizValidator.validate(qs, body)).isEqualTo(QuizValidation.Valid(qs))
    }

    @Test
    fun `QUIZ_BAD_FORMAT 은 문항이 하나 모자라 형식 실패, 다음 호출은 다시 정상`() {
        val fake = FakeAiClient()
        fake.failNext(FakeAiClient.Mode.QUIZ_BAD_FORMAT)
        val bad = (fake.generateQuiz(body, 3, emptyList()) as AiResult.Success).value.questions
        assertThat(QuizValidator.validate(bad, body)).isInstanceOf(QuizValidation.FormatInvalid::class.java)
        val ok = (fake.generateQuiz(body, 3, emptyList()) as AiResult.Success).value.questions
        assertThat(QuizValidator.validate(ok, body)).isInstanceOf(QuizValidation.Valid::class.java)
    }

    @Test
    fun `QUIZ_BAD_EVIDENCE 는 keep 을 뺀 새 문항 근거를 틀리게, badEvidenceNext 는 지정 번호만`() {
        val fake = FakeAiClient()
        val good = (fake.generateQuiz(body, 3, emptyList()) as AiResult.Success).value.questions

        fake.failNext(FakeAiClient.Mode.QUIZ_BAD_EVIDENCE)
        val all = (fake.generateQuiz(body, 3, good.take(1)) as AiResult.Success).value.questions
        assertThat((QuizValidator.validate(all, body) as QuizValidation.EvidenceInvalid).failed).containsExactly(1, 2)

        fake.badEvidenceNext(0, 2)
        val some = (fake.generateQuiz(body, 3, emptyList()) as AiResult.Success).value.questions
        val result = QuizValidator.validate(some, body) as QuizValidation.EvidenceInvalid
        assertThat(result.failed).containsExactly(0, 2)

        // 근거 재요청: 통과 문항을 keep 으로 넘기면 정상 응답이 검증을 통과한다
        val retried = (fake.generateQuiz(body, 3, result.passed) as AiResult.Success).value.questions
        assertThat(retried.first()).isEqualTo(result.passed.single())
        assertThat(QuizValidator.validate(retried, body)).isInstanceOf(QuizValidation.Valid::class.java)

        // 퀴즈 전용 모드가 요약에 걸리면 성공
        fake.failNext(FakeAiClient.Mode.QUIZ_BAD_FORMAT)
        assertThat(fake.summarize(body)).isInstanceOf(AiResult.Success::class.java)
        assertThat(fake.calls).isEqualTo(5)
    }
}
