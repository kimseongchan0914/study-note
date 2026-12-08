package com.studynote.quiz

import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RestController

/** API.md §6 퀴즈(생성·조회). 시도·채점은 [AttemptController]. */
@RestController
class QuizController(
    private val quizService: QuizService,
) {
    /** "퀴즈 풀기"(처음) / "퀴즈 다시 만들기". 새 생성을 시작했으면 202, 아니면 200. 본문은 [QuizView]. 429·404. */
    @PostMapping("/api/notes/{id}/quiz")
    fun request(
        @PathVariable id: Long,
        @RequestBody(required = false) req: QuizRequest?,
    ): ResponseEntity<QuizView> {
        val (started, view) = quizService.request(id, regenerate = req?.regenerate == true)
        return ResponseEntity.status(if (started) HttpStatus.ACCEPTED else HttpStatus.OK).body(view)
    }

    @GetMapping("/api/notes/{id}/quiz")
    fun get(
        @PathVariable id: Long,
    ): QuizView = quizService.view(id)
}
