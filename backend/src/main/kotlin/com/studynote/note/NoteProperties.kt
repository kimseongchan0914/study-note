package com.studynote.note

import org.springframework.boot.context.properties.ConfigurationProperties

/** `note.body-max` ← 환경변수 NOTE_BODY_MAX (기본 20000, UTF-16 길이, ARCH §8) */
@ConfigurationProperties("note")
data class NoteProperties(
    val bodyMax: Int = 20_000,
)
