package com.studynote.tag

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class TagService(
    private val tags: TagRepository,
) {
    /**
     * 이름 목록(이미 trim·중복 제거됨)을 태그 엔티티로 바꾼다. 대소문자 무시로 기존 태그가 있으면 그 태그(기존 표시 이름),
     * 없으면 입력 그대로 새로 만든다.
     */
    @Transactional
    fun resolve(names: List<String>): List<Tag> {
        if (names.isEmpty()) return emptyList()
        val ids =
            names.map { name ->
                tags.upsertId(name) ?: tags.findIdByNameIgnoreCase(name)
                    ?: error("tag upsert returned no row")
            }
        val byId = tags.findAllById(ids).associateBy { it.id }
        return ids.map { byId.getValue(it) }
    }

    /** 노트 id → 태그 이름(이름순). 태그 없는 노트는 키가 없다. */
    @Transactional(readOnly = true)
    fun namesByNoteIds(noteIds: Collection<Long>): Map<Long, List<String>> {
        if (noteIds.isEmpty()) return emptyMap()
        return tags
            .findNoteTagNames(noteIds)
            .groupBy({ it[0] as Long }, { it[1] as String })
    }

    @Transactional(readOnly = true)
    fun listUsed(): List<TagCount> = tags.findUsedWithCount()
}
