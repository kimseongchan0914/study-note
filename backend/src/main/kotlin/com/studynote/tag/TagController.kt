package com.studynote.tag

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/tags")
class TagController(
    private val tagService: TagService,
) {
    /** API.md §4: 노트가 1개 이상 있는 태그만, 이름순. */
    @GetMapping
    fun list(): TagListResponse = TagListResponse(tagService.listUsed())
}

data class TagListResponse(
    val items: List<TagCount>,
)
