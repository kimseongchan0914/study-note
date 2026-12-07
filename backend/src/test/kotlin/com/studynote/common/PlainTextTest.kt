package com.studynote.common

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

/** ARCH §9-1 정규화 규칙 고정. B6 근거 검증이 같은 함수를 쓰므로 결과가 바뀌면 이 테스트가 먼저 깨져야 한다. */
class PlainTextTest {
    private fun n(s: String) = PlainText.normalize(s)

    @Test
    fun `코드 펜스 줄은 지우고 안의 코드는 남긴다`() {
        val md =
            """
            앞 문장
            ```kotlin
            val x = 1
            ```
            ~~~
            plain
            ~~~
            뒤 문장
            """.trimIndent()
        assertThat(n(md)).isEqualTo("앞 문장 val x = 1 plain 뒤 문장")
    }

    @Test
    fun `들여 쓴 펜스 줄도 펜스로 본다`() {
        assertThat(n("- 항목\n  ```\n  code\n  ```")).isEqualTo("항목 code")
    }

    @Test
    fun `인라인 코드는 백틱만 지운다`() {
        assertThat(n("`em.persist()` 를 호출")).isEqualTo("em.persist() 를 호출")
        assertThat(n("``a ` b``")).isEqualTo("a b")
    }

    @Test
    fun `이미지는 alt, 링크는 텍스트만 남긴다`() {
        assertThat(n("![구조도](http://x/a.png) 참고")).isEqualTo("구조도 참고")
        assertThat(n("[공식 문서](https://spring.io/a_b) 를 보라")).isEqualTo("공식 문서 를 보라")
        assertThat(n("[![로고](l.png)](https://x)")).isEqualTo("로고")
        assertThat(n("![](empty.png)빈 alt")).isEqualTo("빈 alt")
    }

    @Test
    fun `HTML 태그와 주석을 지운다`() {
        assertThat(n("<b>굵게</b> 그리고<br/>줄")).isEqualTo("굵게 그리고줄")
        assertThat(n("<script>alert('x')</script>본문")).isEqualTo("alert('x')본문")
        assertThat(n("""<img src=x onerror="alert(1)">사진""")).isEqualTo("사진")
        assertThat(n("앞<!-- 숨김\n주석 -->뒤")).isEqualTo("앞뒤")
        assertThat(n("<!DOCTYPE html>문서")).isEqualTo("문서")
    }

    @Test
    fun `부등호 비교식은 태그가 아니므로 남긴다`() {
        assertThat(n("a < b 이고 c > d")).isEqualTo("a < b 이고 c > d")
        assertThat(n("1 <2 and 3> 0")).isEqualTo("1 <2 and 3> 0")
    }

    @Test
    fun `제목·인용·목록 기호를 줄 앞에서 지운다`() {
        val md =
            """
            # 제목1
            ###### 제목6
            > 인용
            > > 이중 인용
            > ## 인용 안 제목
            - 하이픈
            * 별표
            + 플러스
            1. 번호
            12. 두 자리 번호
              - 들여 쓴 목록
            """.trimIndent()
        assertThat(n(md)).isEqualTo("제목1 제목6 인용 이중 인용 인용 안 제목 하이픈 별표 플러스 번호 두 자리 번호 들여 쓴 목록")
    }

    @Test
    fun `줄 앞 기호 뒤에 공백이 없으면 지우지 않는다`() {
        assertThat(n("#해시태그")).isEqualTo("#해시태그")
        assertThat(n("-5도")).isEqualTo("-5도")
        assertThat(n("1.5배")).isEqualTo("1.5배")
        assertThat(n("본문 중간 # 기호")).isEqualTo("본문 중간 # 기호")
    }

    @Test
    fun `표 구분선 줄은 지우고 셀 구분자는 공백으로`() {
        val md =
            """
            | 이름 | 설명 |
            |------|:----:|
            | JPA  | ORM  |
            """.trimIndent()
        assertThat(n(md)).isEqualTo("이름 설명 JPA ORM")
        assertThat(n("a | b\n--- | ---\nc | d")).isEqualTo("a b c d")
    }

    @Test
    fun `구분자 없는 가로줄은 표 구분선이 아니다`() {
        assertThat(n("위\n\n---\n\n아래")).isEqualTo("위 --- 아래")
    }

    @Test
    fun `강조 기호 별표·밑줄·물결을 모두 지운다`() {
        assertThat(n("**굵게** _기울임_ ~~취소~~ ***둘 다***")).isEqualTo("굵게 기울임 취소 둘 다")
        // 규칙대로 단어 안의 밑줄도 지운다(근거 비교는 양쪽에 같은 함수를 쓰므로 일관됨)
        assertThat(n("body_hash 컬럼")).isEqualTo("bodyhash 컬럼")
        assertThat(n("**굵은 줄**로 시작")).isEqualTo("굵은 줄로 시작")
    }

    @Test
    fun `공백 연속은 하나로, 앞뒤는 trim`() {
        assertThat(n("  a\t\tb\n\n\nc  ")).isEqualTo("a b c")
        assertThat(n("a\r\nb\rc")).isEqualTo("a b c")
        assertThat(n("전각　공백 nbsp")).isEqualTo("전각 공백 nbsp")
    }

    @Test
    fun `대소문자는 바꾸지 않는다`() {
        assertThat(n("JPA Spring jpa")).isEqualTo("JPA Spring jpa")
    }

    @Test
    fun `빈 문자열·기호만 있는 본문은 빈 문자열`() {
        assertThat(n("")).isEqualTo("")
        assertThat(n("   \n\n ")).isEqualTo("")
        assertThat(n("# \n```\n```\n**")).isEqualTo("")
    }

    @Test
    fun `종합 예시`() {
        val md =
            """
            # 영속성 컨텍스트

            엔티티를 **영구 저장**하는 환경. [공식 문서](https://docs.jboss.org)

            - 1차 캐시
            - 변경 감지(`dirty checking`)

            ```java
            em.persist(member);
            ```
            """.trimIndent()
        assertThat(n(md)).isEqualTo("영속성 컨텍스트 엔티티를 영구 저장하는 환경. 공식 문서 1차 캐시 변경 감지(dirty checking) em.persist(member);")
    }

    @Test
    fun `정규화는 멱등이다`() {
        val md = "# 제목\n> **인용** [링크](u) `코드` | 표 |\n- 목록 _강조_"
        assertThat(n(n(md))).isEqualTo(n(md))
    }

    @ParameterizedTest
    @CsvSource("abc,5,abc", "abcdef,3,abc", "abc,3,abc")
    fun `truncate 는 UTF-16 길이로 자른다`(
        text: String,
        max: Int,
        expected: String,
    ) {
        assertThat(PlainText.truncate(text, max)).isEqualTo(expected)
    }

    @Test
    fun `truncate 는 서로게이트 쌍을 반으로 자르지 않는다`() {
        val text = "ab😀cd" // ab😀cd, 길이 6
        assertThat(PlainText.truncate(text, 3)).isEqualTo("ab")
        assertThat(PlainText.truncate(text, 4)).isEqualTo("ab😀")
        assertThat(PlainText.truncate("한글은한글자", 3)).isEqualTo("한글은")
    }
}
