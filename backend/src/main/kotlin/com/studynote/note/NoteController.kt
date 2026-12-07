package com.studynote.note

import com.studynote.common.ApiException
import com.studynote.common.ErrorCode
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

/** API.md §3 노트 */
@RestController
@RequestMapping("/api/notes")
class NoteController(
    private val noteService: NoteService,
) {
    @GetMapping
    fun list(
        @RequestParam(required = false) tag: String?,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "$DEFAULT_SIZE") size: Int,
    ): NotePage {
        val fields = linkedMapOf<String, String>()
        if (page < 0) fields["page"] = "0 이상"
        if (size !in 1..MAX_SIZE) fields["size"] = "1~$MAX_SIZE"
        if (fields.isNotEmpty()) throw ApiException(ErrorCode.VALIDATION, fields = fields)
        return noteService.list(tag, page, size)
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(
        @RequestBody req: NoteRequest,
    ): NoteDetail = noteService.create(req)

    @GetMapping("/{id}")
    fun get(
        @PathVariable id: Long,
    ): NoteDetail = noteService.get(id)

    @PutMapping("/{id}")
    fun update(
        @PathVariable id: Long,
        @RequestBody req: NoteRequest,
    ): NoteDetail = noteService.update(id, req)

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun delete(
        @PathVariable id: Long,
    ) = noteService.delete(id)

    companion object {
        const val DEFAULT_SIZE = 20
        const val MAX_SIZE = 50
    }
}
