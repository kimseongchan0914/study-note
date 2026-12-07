package com.studynote

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication

@SpringBootApplication
class StudyNoteApplication

fun main(args: Array<String>) {
    runApplication<StudyNoteApplication>(*args)
}
