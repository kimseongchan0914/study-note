package com.studynote.tag

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param

interface TagRepository : JpaRepository<Tag, Long> {
    /**
     * 없으면 만들고, 있으면(대소문자 무시) 기존 행의 id 를 준다. 동시에 같은 이름이 들어와도 `lower(name)` 유니크로 하나만 생긴다.
     * 다른 트랜잭션이 막 넣은 행은 이 문장의 스냅샷에 안 보일 수 있어 null 이 올 수 있다 → [findIdByNameIgnoreCase]로 다시 찾는다.
     */
    @Query(
        nativeQuery = true,
        value = """
            with ins as (
                insert into tag(name) values (:name)
                on conflict ((lower(name))) do nothing
                returning id
            )
            select id from ins
            union all
            select id from tag where lower(name) = lower(:name)
            limit 1
        """,
    )
    fun upsertId(
        @Param("name") name: String,
    ): Long?

    @Query(nativeQuery = true, value = "select id from tag where lower(name) = lower(:name)")
    fun findIdByNameIgnoreCase(
        @Param("name") name: String,
    ): Long?

    /** 노트별 태그 이름(목록용, 노트 수와 상관없이 쿼리 1번). */
    @Query(
        "select n.id, t.name from com.studynote.note.Note n join n.tags t " +
            "where n.id in :noteIds order by n.id, lower(t.name), t.name",
    )
    fun findNoteTagNames(
        @Param("noteIds") noteIds: Collection<Long>,
    ): List<Array<Any>>

    /** 노트가 1개 이상인 태그와 노트 수, 이름순. */
    @Query(
        "select new com.studynote.tag.TagCount(t.name, count(n)) " +
            "from com.studynote.note.Note n join n.tags t " +
            "group by t.id, t.name order by lower(t.name), t.name",
    )
    fun findUsedWithCount(): List<TagCount>
}

data class TagCount(
    val name: String,
    val noteCount: Long,
)
