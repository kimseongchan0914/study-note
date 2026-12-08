package com.studynote.quiz

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/** API.md §6 시도 제출·결과 조회(F7) */
@RestController
class AttemptController(
    private val attemptService: AttemptService,
) {
    /** 201 [AttemptResult]. 400 VALIDATION(답 개수·범위), 404, 409 QUIZ_NOT_READY. */
    @PostMapping("/api/quizzes/{quizId}/attempts")
    @ResponseStatus(HttpStatus.CREATED)
    fun submit(
        @PathVariable quizId: Long,
        @RequestBody(required = false) req: AttemptRequest?,
    ): AttemptResult = attemptService.submit(quizId, req)

    /** 결과 화면 새로고침용. 200 [AttemptResult], 404. */
    @GetMapping("/api/attempts/{attemptId}")
    fun get(
        @PathVariable attemptId: Long,
    ): AttemptResult = attemptService.get(attemptId)
}
