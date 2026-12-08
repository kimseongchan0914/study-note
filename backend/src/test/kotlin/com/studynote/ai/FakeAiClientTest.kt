package com.studynote.ai

import com.studynote.common.PlainText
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
}
