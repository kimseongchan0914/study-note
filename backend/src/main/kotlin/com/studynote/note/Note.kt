package com.studynote.note

import com.studynote.tag.Tag
import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.JoinColumn
import jakarta.persistence.JoinTable
import jakarta.persistence.ManyToMany
import jakarta.persistence.Table
import org.hibernate.annotations.JdbcTypeCode
import org.hibernate.type.SqlTypes
import java.time.Instant

@Entity
@Table(name = "note")
class Note(
    @Column(nullable = false, length = 200)
    var title: String,
    @Column(nullable = false, columnDefinition = "text")
    var body: String,
    /** SHA-256(본문 UTF-8) 16진수 64자. 요약 재생성·퀴즈 오래됨 판단에 쓴다. */
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "body_hash", nullable = false, length = 64)
    var bodyHash: String,
    /** PlainText.normalize(body) 앞 120자 */
    @Column(nullable = false, length = 120)
    var preview: String,
    @Column(name = "created_at", nullable = false, updatable = false)
    val createdAt: Instant,
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant,
) {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    val id: Long? = null

    @ManyToMany
    @JoinTable(
        name = "note_tag",
        joinColumns = [JoinColumn(name = "note_id")],
        inverseJoinColumns = [JoinColumn(name = "tag_id")],
    )
    var tags: MutableSet<Tag> = linkedSetOf()
}
