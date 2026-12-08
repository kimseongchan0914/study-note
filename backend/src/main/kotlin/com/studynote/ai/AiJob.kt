package com.studynote.ai

import org.springframework.jdbc.core.RowMapper
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate
import org.springframework.stereotype.Repository
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.sql.Timestamp
import java.time.Clock
import java.time.Instant
import java.time.temporal.ChronoUnit

enum class AiJobType { SUMMARY, QUIZ }

enum class AiJobStatus { QUEUED, RUNNING, DONE, FAILED }

/** 워커가 집은 작업 */
data class AiJob(
    val id: Long,
    val type: AiJobType,
    val noteId: Long,
    val targetId: Long?,
    val attempts: Int,
)

/** ai_job 테이블(ARCH §3·§4). SKIP LOCKED·부분 유니크 ON CONFLICT 때문에 JPA 대신 SQL 로 다룬다. */
@Repository
class AiJobRepository(
    private val jdbc: NamedParameterJdbcTemplate,
) {
    /**
     * QUEUED 작업을 넣는다. 같은 노트·종류의 QUEUED 가 이미 있으면(부분 유니크 ai_job_queued_uk) 넣지 않고 null.
     */
    fun insertQueued(
        type: AiJobType,
        noteId: Long,
        targetId: Long?,
        now: Instant,
    ): Long? =
        jdbc
            .queryForList(
                """
                insert into ai_job(type, note_id, target_id, status, attempts, run_after, created_at, updated_at)
                values (:type, :noteId, :targetId, 'QUEUED', 0, :now, :now, :now)
                on conflict (note_id, type) where status = 'QUEUED' do nothing
                returning id
                """,
                mapOf("type" to type.name, "noteId" to noteId, "targetId" to targetId, "now" to ts(now)),
                Long::class.java,
            ).firstOrNull()

    fun findQueuedId(
        type: AiJobType,
        noteId: Long,
    ): Long? =
        jdbc
            .queryForList(
                "select id from ai_job where note_id = :noteId and type = :type and status = 'QUEUED'",
                mapOf("type" to type.name, "noteId" to noteId),
                Long::class.java,
            ).firstOrNull()

    /**
     * 같은 노트·종류의 QUEUED 작업을 찾아 호출한 트랜잭션이 끝날 때까지 잠근다(FOR UPDATE).
     * 워커의 [claimNext]는 SKIP LOCKED 라 이 작업을 건너뛴다 — 재사용을 결정한 저장 트랜잭션이 커밋되기 전에
     * 워커가 그 작업을 집어 옛 본문으로 실행하는 일이 없다. 그사이 워커가 이미 집어 갔으면 null.
     */
    fun lockQueuedId(
        type: AiJobType,
        noteId: Long,
    ): Long? =
        jdbc
            .queryForList(
                "select id from ai_job where note_id = :noteId and type = :type and status = 'QUEUED' for update",
                mapOf("type" to type.name, "noteId" to noteId),
                Long::class.java,
            ).firstOrNull()

    /** QUEUED 작업의 대상을 바꾼다(재사용). 호출 전에 [lockQueuedId]로 잠가 둔다. */
    fun retarget(
        id: Long,
        targetId: Long,
        now: Instant,
    ): Int =
        jdbc.update(
            "update ai_job set target_id = :targetId, updated_at = :now where id = :id and status = 'QUEUED'",
            mapOf("id" to id, "targetId" to targetId, "now" to ts(now)),
        )

    /**
     * 실행할 QUEUED 1건(run_after ≤ now, 오래된 순)을 `FOR UPDATE SKIP LOCKED`로 잡아 RUNNING 으로 바꾼다(한 문장).
     * 다른 트랜잭션이 잡고 있는 행은 건너뛰므로 워커 둘이 같은 작업을 집지 않는다. [types]에 처리기가 있는 종류만 준다.
     */
    fun claimNext(
        types: Collection<AiJobType>,
        now: Instant,
    ): AiJob? {
        if (types.isEmpty()) return null
        return jdbc
            .query(
                """
                update ai_job set status = 'RUNNING', attempts = attempts + 1, updated_at = :now
                 where id = (select id from ai_job
                              where status = 'QUEUED' and run_after <= :now and type in (:types)
                              order by run_after, id
                              limit 1
                              for update skip locked)
                returning id, type, note_id, target_id, attempts
                """,
                mapOf("now" to ts(now), "types" to types.map { it.name }),
                MAPPER,
            ).firstOrNull()
    }

    /** RUNNING 작업을 끝낸다. 노트가 지워져 작업 행도 cascade 로 사라졌으면 0. */
    fun finish(
        id: Long,
        status: AiJobStatus,
        lastError: String?,
        now: Instant,
    ): Int =
        jdbc.update(
            "update ai_job set status = :status, last_error = :lastError, updated_at = :now where id = :id and status = 'RUNNING'",
            mapOf("id" to id, "status" to status.name, "lastError" to lastError, "now" to ts(now)),
        )

    /**
     * 재시작으로 RUNNING 에 남은 작업 복구(ARCH §4). 반환: (QUEUED 로 되돌린 수, SUPERSEDED 로 끝낸 수)
     * - 같은 노트·종류의 QUEUED 가 이미 있으면 DONE(last_error='SUPERSEDED')
     * - 없으면 그 노트·종류에서 가장 최근 RUNNING 하나만 QUEUED 로, 나머지는 SUPERSEDED (부분 유니크 충돌 없음)
     */
    fun recoverRunning(now: Instant): Pair<Int, Int> {
        val p = mapOf("now" to ts(now))
        val superseded = supersede(p)
        val requeued =
            jdbc.update(
                """
                update ai_job r set status = 'QUEUED', run_after = :now, updated_at = :now
                 where r.status = 'RUNNING'
                   and not exists (select 1 from ai_job q where q.note_id = r.note_id and q.type = r.type and q.status = 'QUEUED')
                """,
                p,
            )
        // 두 문장 사이에 API 가 QUEUED 를 넣었으면 남은 RUNNING 을 마저 끝낸다.
        return requeued to superseded + supersede(p)
    }

    private fun supersede(p: Map<String, Any>): Int =
        jdbc.update(
            """
            update ai_job r set status = 'DONE', last_error = 'SUPERSEDED', updated_at = :now
             where r.status = 'RUNNING'
               and (exists (select 1 from ai_job q where q.note_id = r.note_id and q.type = r.type and q.status = 'QUEUED')
                    or exists (select 1 from ai_job n where n.note_id = r.note_id and n.type = r.type
                                and n.status = 'RUNNING' and n.id > r.id))
            """,
            p,
        )

    private fun ts(i: Instant) = Timestamp.from(i)

    companion object {
        private val MAPPER =
            RowMapper { rs, _ ->
                AiJob(
                    id = rs.getLong("id"),
                    type = AiJobType.valueOf(rs.getString("type")),
                    noteId = rs.getLong("note_id"),
                    targetId = rs.getLong("target_id").takeUnless { rs.wasNull() },
                    attempts = rs.getInt("attempts"),
                )
            }
    }
}

/**
 * 작업 큐에 넣는 쪽(B5 SummaryService·B6 QuizService)이 쓰는 입구.
 * 같은 노트·종류의 대기 작업이 이미 있으면 새로 넣지 않고 그 작업을 재사용한다(연속 저장 시 호출 1회, ARCH §4 동시성).
 */
@Service
class AiJobQueue(
    private val jobs: AiJobRepository,
    private val clock: Clock,
) {
    /**
     * 대기 작업 id(새로 넣었거나 기존 것). 기존 작업을 재사용하면 이 트랜잭션이 끝날 때까지 그 작업을 잠가
     * 워커가 커밋 전 상태(옛 본문)로 집지 않게 한다. 새로 넣은 행도 커밋 전에는 워커에게 보이지 않는다.
     */
    @Transactional
    fun enqueue(
        type: AiJobType,
        noteId: Long,
        targetId: Long? = null,
    ): Long {
        val now = Instant.now(clock).truncatedTo(ChronoUnit.MICROS)
        return jobs.insertQueued(type, noteId, targetId, now)
            ?: jobs.lockQueuedId(type, noteId)
            // 넣으려던 순간 워커가 기존 QUEUED 를 집어 갔으면 한 번 더 넣는다.
            ?: jobs.insertQueued(type, noteId, targetId, now)
            ?: error("ai_job enqueue failed: note=$noteId type=$type")
    }

    /**
     * 새 대상([targetId], 예: 새 quiz 행)에 대한 작업을 넣는다. 같은 노트·종류의 QUEUED 가 이미 있으면(부분 유니크 충돌 →
     * ON CONFLICT DO NOTHING) 새 행을 만들지 않고 그 작업을 잠가 대상을 [targetId]로 바꿔 재사용한다(#35 리뷰, 500 대신).
     * 그 작업이 가리키던 이전 대상은 이미 생성 중이 아니다 — 퀴즈 POST 는 노트를 잠그고 "생성 중이 아님"을 확인한 뒤에만 부른다.
     * 충돌 직후 워커가 그 작업을 집어 갔으면 한 번 더 넣는다.
     */
    @Transactional
    fun enqueueNew(
        type: AiJobType,
        noteId: Long,
        targetId: Long,
    ): Long {
        val now = Instant.now(clock).truncatedTo(ChronoUnit.MICROS)
        return jobs.insertQueued(type, noteId, targetId, now)
            ?: jobs.lockQueuedId(type, noteId)?.also { jobs.retarget(it, targetId, now) }
            ?: jobs.insertQueued(type, noteId, targetId, now)
            ?: error("ai_job enqueue failed: note=$noteId type=$type")
    }

    /**
     * 같은 노트·종류의 QUEUED 작업을 이 트랜잭션이 끝날 때까지 잠그고 id 를 준다(없으면 null).
     * 잠근 동안 워커(SKIP LOCKED)는 그 작업을 집지 않는다.
     */
    @Transactional
    fun lockQueued(
        type: AiJobType,
        noteId: Long,
    ): Long? = jobs.lockQueuedId(type, noteId)

    /** 같은 노트·종류의 대기(QUEUED) 작업이 있는가 */
    @Transactional(readOnly = true)
    fun hasQueued(
        type: AiJobType,
        noteId: Long,
    ): Boolean = jobs.findQueuedId(type, noteId) != null
}
