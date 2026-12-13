package com.studynote.quizeval

import java.util.Locale

/** [EvalReport] → report.md(요약 표 + 노트별 결과 표 + 사람 검토용 문항 목록) */
object EvalMarkdown {
    fun render(r: EvalReport): String =
        buildString {
            val s = r.summary
            appendLine("# 퀴즈 평가 리포트")
            appendLine()
            appendLine("- 생성 시각: ${r.generatedAt}")
            appendLine("- 퀴즈 모델: `${r.quizModel}`" + (r.fallbackModel?.let { " (예비: `$it`)" } ?: ""))
            appendLine("- 호출 간격: ${r.minIntervalMs}ms 이상")
            appendLine()
            appendLine("## 요약")
            appendLine()
            appendLine("| 항목 | 값 |")
            appendLine("| --- | --- |")
            appendLine("| 노트 | ${s.notes} |")
            appendLine("| 성공(READY) / 실패 | ${s.ready} / ${s.failed} |")
            appendLine("| 형식 통과 노트(최종) | ${s.formatPassed} |")
            appendLine("| 형식 첫 통과 노트 / 노트 | ${s.formatFirstPassed} / ${s.notes} |")
            appendLine("| 최종 근거 통과 문항 / 기대 문항 | ${s.finalEvidencePassed} / ${s.expectedQuestions} |")
            appendLine("| 처음 생성 근거 실패 문항 / 검사 문항 | ${s.firstEvidenceFailed} / ${s.firstEvidenceChecked} (${percent(s.firstEvidenceFailRate)}) |")
            appendLine("| 실제 호출 수 | ${s.apiCalls} |")
            appendLine()
            appendLine("근거 검증은 자동 근사치다(근거 문장이 노트에 그대로 있는지만 본다). 문항이 노트와 맞는지는 아래 목록을 사람이 확인한다.")
            appendLine()
            appendLine("## 노트별 결과")
            appendLine()
            appendLine("| 파일 | 길이 | 상태 | 형식 | 근거 통과 | 형식 재시도 | 근거 재요청 | 호출 | 실패 사유 |")
            appendLine("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
            r.notes.forEach { n ->
                val reason = n.failReason?.let { it + (n.failDetail?.takeIf { d -> d != it }?.let { d -> " ($d)" } ?: "") } ?: ""
                appendLine(
                    "| ${cell(n.file)} | ${n.bodyLength} | ${n.status} | ${if (n.formatPassed) "통과" else "실패"} | " +
                        "${n.evidencePassed}/${n.expectedQuestions} | ${n.formatRetries} | ${n.evidenceRetries} | ${n.apiCalls} | ${cell(reason)} |",
                )
            }
            appendLine()
            appendLine("## 문항 검토")
            r.notes.forEach { n ->
                appendLine()
                appendLine("### ${n.file}")
                appendLine()
                appendLine("단계: " + n.attempts.joinToString(" → ") { a -> a.stage + "=" + a.result + (a.detail?.let { " ($it)" } ?: "") })
                if (n.questions.isEmpty()) {
                    appendLine()
                    appendLine("(검증한 문항 없음)")
                }
                n.questions.forEachIndexed { i, q ->
                    appendLine()
                    appendLine("${i + 1}. ${oneLine(q.question)} — 근거 ${if (q.evidencePassed) "통과" else "실패"}")
                    q.options.forEachIndexed { j, o -> appendLine("   - ${if (j == q.answerIndex) "**(정답)** " else ""}${oneLine(o)}") }
                    appendLine("   - 해설: ${oneLine(q.explanation)}")
                    appendLine("   - 근거: ${oneLine(q.evidence)}")
                }
            }
        }

    private fun percent(rate: Double?): String = rate?.let { String.format(Locale.ROOT, "%.1f%%", it * 100) } ?: "-"

    private fun oneLine(s: String): String = s.replace(Regex("""\s+"""), " ").trim()

    private fun cell(s: String): String = oneLine(s).replace("|", "\\|")
}
