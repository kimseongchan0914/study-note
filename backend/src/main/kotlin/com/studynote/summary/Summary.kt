package com.studynote.summary

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.hibernate.annotations.JdbcTypeCode
import org.hibernate.type.SqlTypes
import java.time.Instant

enum class SummaryStatus { PENDING, DONE, FAILED, LIMITED }

/** 노트당 하나(note_id PK). 행 생성·PENDING 전환은 [SummaryRepository.upsertPending]로만 한다. */
@Entity
@Table(name = "summary")
class Summary(
    @Id
    @Column(name = "note_id")
    val noteId: Long,
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    var status: SummaryStatus,
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    var lines: List<String>? = null,
    @Column(name = "fail_reason", length = 32)
    var failReason: String? = null,
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "source_hash", length = 64)
    var sourceHash: String? = null,
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant,
)
