package com.studynote.ai

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/ai")
class AiUsageController(
    private val usageService: AiUsageService,
) {
    /** API.md §7 */
    @GetMapping("/usage")
    fun usage(): AiUsageView = usageService.usage()
}
