package com.studynote.summary

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/** API.md §5 요약 */
@RestController
class SummaryController(
    private val summaryService: SummaryService,
) {
    /** 다시 생성. 202 { status: PENDING }(이미 PENDING 이었어도 같은 응답), 429 AI_LIMIT_REACHED, 404. */
    @PostMapping("/api/notes/{id}/summary/regenerate")
    @ResponseStatus(HttpStatus.ACCEPTED)
    fun regenerate(
        @PathVariable id: Long,
    ): SummaryRegenerateResponse = SummaryRegenerateResponse(summaryService.regenerate(id))
}
