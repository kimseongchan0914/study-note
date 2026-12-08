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

    /** AI 작업용: 실행 시점의 본문과 그 해시(태그는 읽지 않음). */
    @Query("select new com.studynote.note.NoteContent(n.body, n.bodyHash) from Note n where n.id = :id")
    fun findContent(
        @Param("id") id: Long,
    ): NoteContent?

    /**
     * 지금 커밋된 본문 해시를 읽고 노트 행을 공유 잠금한다(FOR SHARE).
     * 본문을 바꾸는 트랜잭션(행 갱신 잠금)이 진행 중이면 그 커밋을 기다린 뒤 새 해시를 본다.
     */
    @Query(nativeQuery = true, value = "select body_hash from note where id = :id for share")
    fun lockBodyHash(
        @Param("id") id: Long,
    ): String?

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

/** AI 작업이 읽는 노트 본문(ARCH §4: 실행 시점 본문으로 생성) */
data class NoteContent(
    val body: String,
    val bodyHash: String,
)
