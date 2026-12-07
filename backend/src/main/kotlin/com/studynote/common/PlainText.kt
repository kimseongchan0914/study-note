package com.studynote.common

/**
 * 마크다운을 비교·미리보기용 평문으로 바꾼다(ARCH §9-1).
 * 노트 `preview`, 퀴즈 근거(evidence) 검증·비교가 **모두 이 함수 하나**를 쓴다. 규칙을 바꾸면 근거 검증 결과도 바뀌므로
 * 단위 테스트(PlainTextTest)로 고정한다.
 *
 * 순서
 * 1. 코드 펜스 줄(``` · ~~~ 로 시작하는 줄) 제거 — 안의 코드는 남김
 * 2. 인라인 코드 백틱 제거
 * 3. 이미지 `![alt](url)` → alt
 * 4. 링크 `[text](url)` → text
 * 5. HTML 태그 제거
 * 6. 줄 앞 `>`·`#`·목록 기호(`-` `*` `+` `1.`) 제거, 표 구분선 줄 제거, 표 `|` → 공백
 * 7. 강조 기호 `*` `_` `~` 제거
 * 8. 모든 공백 연속 → 공백 하나, 앞뒤 trim
 * 대소문자는 바꾸지 않는다.
 */
object PlainText {
    private val FENCE_LINE = Regex("""^\s*(```|~~~).*$""")
    private val IMAGE = Regex("""!\[([^\]]*)]\([^)]*\)""")
    private val LINK = Regex("""\[([^\]]*)]\([^)]*\)""")

    // `<` 바로 뒤에 글자·`/`·`!` 가 와야 태그로 본다(`a < b` 같은 비교식은 남김). 주석도 지운다.
    private val HTML_COMMENT = Regex("""<!--.*?-->""", RegexOption.DOT_MATCHES_ALL)
    private val HTML_TAG = Regex("""</?[A-Za-z][^<>]*>|<![A-Za-z][^<>]*>""")

    // 인용(> 여러 겹) → 제목(#…, 뒤에 공백이나 줄 끝) → 목록 기호(뒤에 공백) 순으로 줄 앞에서 떼어 낸다.
    private val LINE_PREFIX = Regex("""^\s*(?:>\s*)*(?:#{1,6}(?=\s|$)|[-*+](?=\s)|\d+\.(?=\s))?""")

    // 표 구분선: `|`·`-`·`:`·공백으로만 된 줄이면서 `|`와 `-`를 모두 포함
    private val TABLE_SEPARATOR = Regex("""^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$""")
    private val EMPHASIS = Regex("""[*_~]""")
    private val SPACES = Regex("""(?U)\s+""")

    fun normalize(markdown: String): String {
        val lines =
            markdown
                .replace("\r\n", "\n")
                .replace('\r', '\n')
                .split('\n')
                .filterNot { FENCE_LINE.matches(it) }

        var text = lines.joinToString("\n")
        text = text.replace("`", "")
        text = IMAGE.replace(text) { it.groupValues[1] }
        text = LINK.replace(text) { it.groupValues[1] }
        text = HTML_COMMENT.replace(text, "")
        text = HTML_TAG.replace(text, "")

        text =
            text
                .split('\n')
                .filterNot { it.contains('|') && it.contains('-') && TABLE_SEPARATOR.matches(it) }
                .joinToString("\n") { LINE_PREFIX.replaceFirst(it, "").replace('|', ' ') }

        text = EMPHASIS.replace(text, "")
        return SPACES.replace(text, " ").trim()
    }

    /**
     * 앞에서 [max]개 UTF-16 문자까지 자른다. 서로게이트 쌍(이모지 등)이 경계에 걸리면 반쪽을 남기지 않으려고 그 쌍을 뺀다
     * (반쪽 서로게이트는 UTF-8로 저장할 수 없음).
     */
    fun truncate(
        text: String,
        max: Int,
    ): String {
        if (text.length <= max) return text
        val end = if (Character.isHighSurrogate(text[max - 1])) max - 1 else max
        return text.substring(0, end)
    }
}
