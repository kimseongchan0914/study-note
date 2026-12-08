package com.studynote.ai

import com.studynote.ai.AiUsageService.Companion.nextReset
import com.studynote.ai.AiUsageService.Companion.pacificDate
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.time.Instant
import java.time.LocalDate

/** 태평양 날짜·resetAt 계산(서머타임 경계 포함). 2026년 서머타임: 3월 8일 시작, 11월 1일 끝. */
class PacificTimeTest {
    private fun t(s: String) = Instant.parse(s)

    @Test
    fun `겨울(PST, UTC-8) 자정 경계`() {
        assertThat(pacificDate(t("2026-12-08T07:59:59Z"))).isEqualTo(LocalDate.parse("2026-12-07"))
        assertThat(nextReset(t("2026-12-08T07:59:59Z"))).isEqualTo(t("2026-12-08T08:00:00Z"))
        assertThat(pacificDate(t("2026-12-08T08:00:00Z"))).isEqualTo(LocalDate.parse("2026-12-08"))
        assertThat(nextReset(t("2026-12-08T08:00:00Z"))).isEqualTo(t("2026-12-09T08:00:00Z"))
    }

    @Test
    fun `여름(PDT, UTC-7) 자정 경계`() {
        assertThat(pacificDate(t("2026-07-01T06:59:59Z"))).isEqualTo(LocalDate.parse("2026-06-30"))
        assertThat(pacificDate(t("2026-07-01T07:00:00Z"))).isEqualTo(LocalDate.parse("2026-07-01"))
        assertThat(nextReset(t("2026-07-01T06:59:59Z"))).isEqualTo(t("2026-07-01T07:00:00Z"))
    }

    @Test
    fun `서머타임 시작일(3월 8일, 23시간짜리 날)`() {
        // 3/7 PST 오후 → 다음 자정 3/8 00:00 PST
        assertThat(nextReset(t("2026-03-07T20:00:00Z"))).isEqualTo(t("2026-03-08T08:00:00Z"))
        // 3/8 (02:00 PST → 03:00 PDT 전환 뒤) → 다음 자정 3/9 00:00 PDT
        assertThat(pacificDate(t("2026-03-08T12:00:00Z"))).isEqualTo(LocalDate.parse("2026-03-08"))
        assertThat(nextReset(t("2026-03-08T12:00:00Z"))).isEqualTo(t("2026-03-09T07:00:00Z"))
        assertThat(pacificDate(t("2026-03-09T06:59:59Z"))).isEqualTo(LocalDate.parse("2026-03-08"))
        assertThat(pacificDate(t("2026-03-09T07:00:00Z"))).isEqualTo(LocalDate.parse("2026-03-09"))
    }

    @Test
    fun `서머타임 끝나는 날(11월 1일, 25시간짜리 날)`() {
        assertThat(nextReset(t("2026-10-31T20:00:00Z"))).isEqualTo(t("2026-11-01T07:00:00Z"))
        assertThat(pacificDate(t("2026-11-01T07:00:00Z"))).isEqualTo(LocalDate.parse("2026-11-01"))
        assertThat(nextReset(t("2026-11-01T07:00:00Z"))).isEqualTo(t("2026-11-02T08:00:00Z"))
        assertThat(pacificDate(t("2026-11-02T07:59:59Z"))).isEqualTo(LocalDate.parse("2026-11-01"))
    }
}
