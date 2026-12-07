package com.studynote.tag

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.Table

/** 태그. 유니크는 DB의 `lower(name)` 인덱스 하나뿐이고, [name]은 처음 입력된 표시 이름 그대로다(ARCH §3). */
@Entity
@Table(name = "tag")
class Tag(
    @Column(nullable = false, length = 30)
    val name: String,
) {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    val id: Long? = null
}
