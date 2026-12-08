package com.studynote.quiz

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.studynote.ai.Question
import com.studynote.common.PlainText
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test

class QuizValidatorTest {
    private val mapper = jacksonObjectMapper()

    /** 마크다운이 섞인 본문(800자 미만 → 3문항) */
    private val body =
        """
        # 영속성 컨텍스트
        엔티티를 **영구 저장**하는 환경이며 1차 캐시를 가진다.
        > 같은 트랜잭션에서는 `같은 엔티티 인스턴스`를 돌려준다.
        - 변경 감지는 [플러시](https://example.com) 시점에 스냅샷과 비교해서 동작한다.
        """.trimIndent()

    private val evidences =
        listOf(
            "엔티티를 **영구 저장**하는 환경이며 1차 캐시를 가진다.", // 마크다운 그대로 복사
            "같은 트랜잭션에서는 같은 엔티티 인스턴스를 돌려준다.", // 마크다운을 뗀 평문
            "변경 감지는 [플러시](https://example.com) 시점에 스냅샷과   비교해서", // 링크·공백 연속
        )

    private fun q(
        i: Int,
        evidence: String = evidences[i % evidences.size],
        options: List<String> = listOf("보기 $i-1", "보기 $i-2", "보기 $i-3", "보기 $i-4"),
        answerIndex: Int = 0,
        question: String = "질문 $i",
        explanation: String = "해설 $i",
    ) = Question(question, options, answerIndex, explanation, evidence)

    private fun three() = (0 until 3).map { q(it) }

    private fun format(
        questions: List<Question>,
        body: String = this.body,
    ) = QuizValidator.validate(questions, body) as QuizValidation.FormatInvalid

    @Test
    fun `마크다운이 섞인 본문에서 원문 그대로·평문·공백이 다른 근거 모두 통과`() {
        val qs = three()
        assertThat(QuizValidator.validate(qs, body)).isEqualTo(QuizValidation.Valid(qs))
    }

    @Test
    fun `문항 수 - 본문 800자 미만이면 3, 800자 이상이면 5`() {
        val sentence = "엔티티를 영구 저장하는 환경이며 1차 캐시를 가진다. "
        val base = body + "\n" + sentence.repeat(30)
        val b799 = base.take(799)
        val b800 = base.take(800)
        assertThat(b799.length).isEqualTo(799)

        val three = three()
        val five = (0 until 5).map { q(it, evidence = evidences[0]) }
        assertThat(QuizValidator.validate(three, b799)).isInstanceOf(QuizValidation.Valid::class.java)
        assertThat(format(five, b799).reason).isEqualTo("QUESTION_COUNT:5/3")
        assertThat(QuizValidator.validate(five, b800)).isInstanceOf(QuizValidation.Valid::class.java)
        assertThat(format(three, b800).reason).isEqualTo("QUESTION_COUNT:3/5")
        assertThat(format(three.take(2)).reason).isEqualTo("QUESTION_COUNT:2/3")
    }

    @Test
    fun `보기는 정확히 4개`() {
        val three = listOf("a", "b", "c")
        val five = listOf("a", "b", "c", "d", "e")
        assertThat(format(listOf(q(0), q(1, options = three), q(2))).reason).isEqualTo("OPTION_COUNT:q1")
        assertThat(format(listOf(q(0), q(1), q(2, options = five))).reason).isEqualTo("OPTION_COUNT:q2")
    }

    @Test
    fun `보기 중복은 공백·대소문자 정규화 후 비교`() {
        val dupCase = listOf("JPA", "jpa", "Hibernate", "JDBC")
        val dupSpace = listOf("1차  캐시", " 1차 캐시 ", "스냅샷", "플러시")
        val dupTab = listOf("변경\t감지", "변경 감지", "스냅샷", "플러시")
        listOf(dupCase, dupSpace, dupTab).forEach { options ->
            assertThat(format(listOf(q(0, options = options), q(1), q(2))).reason).isEqualTo("DUPLICATE_OPTION:q0")
        }
        val distinct = listOf("1차 캐시", "1차캐시", "JPA", "JPQL") // 공백이 있고 없음은 다른 보기
        assertThat(QuizValidator.validate(listOf(q(0, options = distinct), q(1), q(2)), body))
            .isInstanceOf(QuizValidation.Valid::class.java)
    }

    @Test
    fun `answerIndex 는 0~3`() {
        listOf(0, 3).forEach { assertThat(QuizValidator.validate(listOf(q(0, answerIndex = it), q(1), q(2)), body)).isInstanceOf(QuizValidation.Valid::class.java) }
        assertThat(format(listOf(q(0), q(1, answerIndex = -1), q(2))).reason).isEqualTo("ANSWER_INDEX:q1")
        assertThat(format(listOf(q(0), q(1), q(2, answerIndex = 4))).reason).isEqualTo("ANSWER_INDEX:q2")
    }

    @Test
    fun `빈 필드(공백만 포함) - 질문·보기·해설·근거`() {
        val cases =
            listOf(
                q(1, question = " "),
                q(1, options = listOf("a", "", "c", "d")),
                q(1, options = listOf("a", "b", "\n", "d")),
                q(1, explanation = ""),
                q(1, evidence = "  "),
            )
        cases.forEach { assertThat(format(listOf(q(0), it, q(2))).reason).isEqualTo("BLANK_FIELD:q1") }
    }

    @Test
    fun `형식 실패가 있으면 근거는 보지 않는다`() {
        val result = format(listOf(q(0, evidence = "노트에 없는 아주 긴 근거 문장입니다 정말로요"), q(1, answerIndex = 9), q(2)))
        assertThat(result.reason).isEqualTo("ANSWER_INDEX:q1")
    }

    @Test
    fun `근거 길이 경계 - 정규화 후 19자 실패, 20자 통과`() {
        val text = "가나다라마바사아자차카타파하ABCDEFGHIJ" // 24자
        val b = "앞 문장. $text 뒤 문장."
        val e20 = text.take(20)
        val e19 = text.take(19)
        val opts = { i: Int -> listOf("보기 $i-1", "보기 $i-2", "보기 $i-3", "보기 $i-4") }
        val qs = listOf(Question("질문", opts(0), 0, "해설", e20), Question("질문", opts(1), 0, "해설", e19), Question("질문", opts(2), 0, "해설", "**$e19**"))
        val result = QuizValidator.validate(qs, b) as QuizValidation.EvidenceInvalid
        assertThat(result.failed).containsExactly(1, 2) // 강조 기호 ** 는 정규화로 빠져 19자
        assertThat(result.passed).containsExactly(qs[0])
    }

    @Test
    fun `여러 문항이 근거 실패면 실패 번호 전부와 통과 문항을 순서대로 준다`() {
        val body5 = body + "\n" + "엔티티를 영구 저장하는 환경이며 1차 캐시를 가진다. ".repeat(30)
        val qs =
            listOf(
                q(0),
                q(1, evidence = "노트에 없는 내용을 지어낸 근거 문장입니다. 길이는 충분합니다."),
                q(2),
                q(3, evidence = "영구 저장하는 환경이며 2차 캐시를 가진다."), // 한 글자 다름
                q(4, evidence = "변경 감지는 플러시 시점에"), // 본문에 있지만 20자 미만
            )
        val result = QuizValidator.validate(qs, body5) as QuizValidation.EvidenceInvalid
        assertThat(result.failed).containsExactly(1, 3, 4)
        assertThat(result.passed).containsExactly(qs[0], qs[2])
    }

    @Test
    fun `근거 대소문자는 정규화하지 않는다`() {
        val b = "Persistence Context 는 엔티티를 관리하는 논리적인 공간이다."
        val opts = listOf("a", "b", "c", "d")
        val upper = Question("질문", opts, 0, "해설", "PERSISTENCE CONTEXT 는 엔티티를 관리하는")
        val same = Question("질문", opts, 0, "해설", "Persistence Context 는 엔티티를 관리하는")
        val result = QuizValidator.validate(listOf(same, upper, same), b) as QuizValidation.EvidenceInvalid
        assertThat(result.failed).containsExactly(1)
    }

    @Test
    fun `parse - 모델 출력 JSON 을 문항으로, 필드 누락·타입 오류는 null`() {
        val ok =
            """{"questions":[{"question":"q","options":["a","b","c","d"],"answerIndex":2,"explanation":"e","evidence":"ev"}]}"""
        assertThat(QuizValidator.parse(mapper.readTree(ok))!!.questions)
            .containsExactly(Question("q", listOf("a", "b", "c", "d"), 2, "e", "ev"))

        val bad =
            listOf(
                """{}""",
                """{"questions":{}}""",
                """{"questions":[{"options":["a","b","c","d"],"answerIndex":0,"explanation":"e","evidence":"ev"}]}""",
                """{"questions":[{"question":"q","options":"a","answerIndex":0,"explanation":"e","evidence":"ev"}]}""",
                """{"questions":[{"question":"q","options":["a",1,"c","d"],"answerIndex":0,"explanation":"e","evidence":"ev"}]}""",
                """{"questions":[{"question":"q","options":["a","b","c","d"],"answerIndex":"0","explanation":"e","evidence":"ev"}]}""",
                """{"questions":[{"question":"q","options":["a","b","c","d"],"answerIndex":1.5,"explanation":"e","evidence":"ev"}]}""",
                """{"questions":[{"question":"q","options":["a","b","c","d"],"answerIndex":0,"explanation":null,"evidence":"ev"}]}""",
                """{"questions":[{"question":"q","options":["a","b","c","d"],"answerIndex":0,"explanation":"e"}]}""",
            )
        bad.forEach { assertThat(QuizValidator.parse(mapper.readTree(it))).`as`(it).isNull() }
        // 개수 틀림은 parse 가 아니라 validate 가 잡는다
        assertThat(QuizValidator.parse(mapper.readTree("""{"questions":[]}"""))!!.questions).isEmpty()
    }

    @Test
    fun `근거 비교는 PlainText normalize 와 같은 규칙`() {
        // 표·목록 기호가 섞인 본문
        val b = "| 개념 | 설명 |\n|---|---|\n| 1차 캐시 | 같은 엔티티를 _한 번만_ 조회한다 |"
        val evidence = "1차 캐시 | 같은 엔티티를 _한 번만_ 조회한다"
        assertThat(PlainText.normalize(b)).contains(PlainText.normalize(evidence))
        val opts = listOf("a", "b", "c", "d")
        val qs = List(3) { Question("질문 $it", opts, 0, "해설", evidence) }
        assertThat(QuizValidator.validate(qs, b)).isInstanceOf(QuizValidation.Valid::class.java)
    }
}
