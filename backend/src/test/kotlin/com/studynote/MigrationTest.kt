package com.studynote

import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.session.Session
import org.springframework.session.SessionRepository
import org.springframework.transaction.support.TransactionTemplate

class MigrationTest : IntegrationTest() {
    @Autowired
    lateinit var jdbc: JdbcTemplate

    @Autowired
    lateinit var tx: TransactionTemplate

    @Autowired
    lateinit var sessionRepository: SessionRepository<*>

    @Test
    fun `V1 이 성공으로 적용된다`() {
        val rows = jdbc.queryForList("select version, success from flyway_schema_history where version is not null")
        assertThat(rows).hasSize(1)
        assertThat(rows[0]["version"]).isEqualTo("1")
        assertThat(rows[0]["success"]).isEqualTo(true)
    }

    @Test
    fun `ARCH 3장 테이블과 Spring Session 테이블이 모두 있다`() {
        val tables =
            jdbc.queryForList(
                "select table_name from information_schema.tables where table_schema = 'public'",
                String::class.java,
            )
        assertThat(tables).contains(
            "note", "tag", "note_tag", "summary", "quiz", "quiz_attempt",
            "ai_job", "ai_usage_day", "ai_model_block",
            "spring_session", "spring_session_attributes",
        )
    }

    @Test
    fun `tag 는 lower(name) 으로만 유니크하다`() {
        rollback {
            jdbc.update("insert into tag(name) values ('JPA')")
            assertThatThrownBy { jdbc.update("insert into tag(name) values ('jpa')") }
                .isInstanceOf(DataIntegrityViolationException::class.java)
        }
        val uniqueIndexes =
            jdbc.queryForList(
                "select indexdef from pg_indexes where tablename = 'tag' and indexdef like 'CREATE UNIQUE%' and indexname <> 'tag_pkey'",
                String::class.java,
            )
        assertThat(uniqueIndexes).singleElement().asString().contains("lower((name)::text)")
    }

    @Test
    fun `같은 노트·종류의 QUEUED ai_job 은 하나뿐이다`() {
        rollback {
            val noteId = insertNote()
            val insertJob = "insert into ai_job(type, note_id, status, run_after, created_at, updated_at) values ('SUMMARY', ?, ?, now(), now(), now())"
            jdbc.update(insertJob, noteId, "QUEUED")
            jdbc.update(insertJob, noteId, "RUNNING")
            jdbc.update(insertJob, noteId, "DONE")
            assertThatThrownBy { jdbc.update(insertJob, noteId, "QUEUED") }
                .isInstanceOf(DataIntegrityViolationException::class.java)
        }
    }

    @Test
    fun `노트를 지우면 딸린 행이 cascade 로 지워진다`() {
        rollback {
            val noteId = insertNote()
            val tagId = jdbc.queryForObject("insert into tag(name) values ('cascade') returning id", Long::class.java)!!
            jdbc.update("insert into note_tag(note_id, tag_id) values (?, ?)", noteId, tagId)
            jdbc.update("insert into summary(note_id, status, updated_at) values (?, 'PENDING', now())", noteId)
            val quizId =
                jdbc.queryForObject(
                    "insert into quiz(note_id, status, created_at, updated_at) values (?, 'READY', now(), now()) returning id",
                    Long::class.java,
                    noteId,
                )!!
            jdbc.update(
                "insert into quiz_attempt(quiz_id, answers, score, total, created_at) values (?, '[0,1,2]'::jsonb, 2, 3, now())",
                quizId,
            )
            jdbc.update(
                "insert into ai_job(type, note_id, status, run_after, created_at, updated_at) values ('QUIZ', ?, 'QUEUED', now(), now(), now())",
                noteId,
            )

            jdbc.update("delete from note where id = ?", noteId)

            for (table in listOf("note_tag", "summary", "quiz", "ai_job")) {
                assertThat(jdbc.queryForObject("select count(*) from $table where note_id = ?", Long::class.java, noteId))
                    .`as`(table).isZero()
            }
            assertThat(jdbc.queryForObject("select count(*) from quiz_attempt where quiz_id = ?", Long::class.java, quizId)).isZero()
            assertThat(jdbc.queryForObject("select count(*) from tag where id = ?", Long::class.java, tagId)).isOne()
        }
    }

    @Test
    fun `Spring Session JDBC 가 V1 테이블로 세션을 저장·조회한다`() {
        @Suppress("UNCHECKED_CAST")
        val sessions = sessionRepository as SessionRepository<Session>
        val session = sessions.createSession()
        session.setAttribute("probe", "value")
        sessions.save(session)
        try {
            assertThat(sessions.findById(session.id)?.getAttribute<String>("probe")).isEqualTo("value")
        } finally {
            sessions.deleteById(session.id)
        }
    }

    private fun insertNote(): Long =
        jdbc.queryForObject(
            """
            insert into note(title, body, body_hash, preview, created_at, updated_at)
            values ('t', 'b', repeat('0', 64), 'b', now(), now()) returning id
            """.trimIndent(),
            Long::class.java,
        )!!

    private fun rollback(block: () -> Unit) {
        tx.executeWithoutResult { status ->
            status.setRollbackOnly()
            block()
        }
    }
}
