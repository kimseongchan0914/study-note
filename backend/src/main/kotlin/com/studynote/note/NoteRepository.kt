package com.studynote.note

import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.EntityGraph
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import java.time.Instant

interface NoteRepository : JpaRepository<Note, Long> {
    /** 한 문장으로 지운다(딸린 행은 DB cascade). 지운 행 수를 준다. */
    @Modifying
    @Query("delete from Note n where n.id = :id")
    fun deleteNoteById(
        @Param("id") id: Long,
    ): Int

    @EntityGraph(attributePaths = ["tags"])
    fun findWithTagsById(id: Long): Note?

    /** 목록 한 페이지(본문은 읽지 않음). 정렬은 Pageable 로 준다. */
    @Query(
        value = "select new com.studynote.note.NoteRow(n.id, n.title, n.preview, n.updatedAt) from Note n",
        countQuery = "select count(n) from Note n",
    )
    fun findRows(pageable: Pageable): Page<NoteRow>

    /** 태그(대소문자 무시) 필터. tag 는 lower(name) 유니크라 노트당 많아야 한 번 걸리므로 중복 행이 없다. */
    @Query(
        value =
            "select new com.studynote.note.NoteRow(n.id, n.title, n.preview, n.updatedAt) " +
                "from Note n join n.tags t where lower(t.name) = lower(:tag)",
        countQuery = "select count(n) from Note n join n.tags t where lower(t.name) = lower(:tag)",
    )
    fun findRowsByTag(
        @Param("tag") tag: String,
        pageable: Pageable,
    ): Page<NoteRow>
}

data class NoteRow(
    val id: Long,
    val title: String,
    val preview: String,
    val updatedAt: Instant,
)
