-- study-note V1: ARCHITECTURE.md v1.1 3장 전체 테이블 + Spring Session JDBC 표준 스키마(PostgreSQL)

-- ---------------------------------------------------------------- note
CREATE TABLE note (
    id          bigserial    PRIMARY KEY,
    title       varchar(200) NOT NULL,
    body        text         NOT NULL,          -- 최대 길이(UTF-16 기준)는 앱에서 검사
    body_hash   char(64)     NOT NULL,          -- SHA-256(body) hex
    preview     varchar(120) NOT NULL,
    created_at  timestamptz  NOT NULL,
    updated_at  timestamptz  NOT NULL
);
CREATE INDEX note_updated_at_idx ON note (updated_at DESC);

-- ---------------------------------------------------------------- tag
CREATE TABLE tag (
    id    bigserial   PRIMARY KEY,
    name  varchar(30) NOT NULL
);
-- 유니크는 lower(name) 인덱스 하나뿐(대소문자 무시, 표시 이름은 처음 입력 그대로)
CREATE UNIQUE INDEX tag_name_lower_uk ON tag (lower(name));

CREATE TABLE note_tag (
    note_id  bigint NOT NULL REFERENCES note (id) ON DELETE CASCADE,
    tag_id   bigint NOT NULL REFERENCES tag (id),
    PRIMARY KEY (note_id, tag_id)
);
CREATE INDEX note_tag_tag_id_idx ON note_tag (tag_id);

-- ---------------------------------------------------------------- summary
CREATE TABLE summary (
    note_id      bigint      PRIMARY KEY REFERENCES note (id) ON DELETE CASCADE,
    status       varchar(16) NOT NULL,
    lines        jsonb       NULL,
    fail_reason  varchar(32) NULL,
    source_hash  char(64)    NULL,              -- 요약을 만든 본문의 body_hash (PENDING 동안 없음)
    updated_at   timestamptz NOT NULL,
    CONSTRAINT summary_status_ck CHECK (status IN ('PENDING', 'DONE', 'FAILED', 'LIMITED'))
);

-- ---------------------------------------------------------------- quiz
CREATE TABLE quiz (
    id           bigserial   PRIMARY KEY,
    note_id      bigint      NOT NULL REFERENCES note (id) ON DELETE CASCADE,
    status       varchar(16) NOT NULL,
    questions    jsonb       NULL,
    fail_reason  varchar(32) NULL,
    source_hash  char(64)    NULL,              -- 퀴즈를 만든 본문의 body_hash (GENERATING 동안 없음)
    created_at   timestamptz NOT NULL,
    updated_at   timestamptz NOT NULL,
    CONSTRAINT quiz_status_ck CHECK (status IN ('GENERATING', 'READY', 'FAILED', 'LIMITED'))
);
CREATE INDEX quiz_note_id_idx        ON quiz (note_id, id DESC);
CREATE INDEX quiz_note_status_id_idx ON quiz (note_id, status, id DESC);

CREATE TABLE quiz_attempt (
    id          bigserial   PRIMARY KEY,
    quiz_id     bigint      NOT NULL REFERENCES quiz (id) ON DELETE CASCADE,
    answers     jsonb       NOT NULL,           -- int 배열
    score       int         NOT NULL,
    total       int         NOT NULL,
    created_at  timestamptz NOT NULL
);
CREATE INDEX quiz_attempt_quiz_created_idx ON quiz_attempt (quiz_id, created_at DESC);

-- ---------------------------------------------------------------- ai
CREATE TABLE ai_job (
    id          bigserial   PRIMARY KEY,
    type        varchar(16) NOT NULL,
    note_id     bigint      NOT NULL REFERENCES note (id) ON DELETE CASCADE,
    target_id   bigint      NULL,               -- quiz id 등
    status      varchar(16) NOT NULL,
    attempts    int         NOT NULL DEFAULT 0,
    run_after   timestamptz NOT NULL,
    last_error  varchar(64) NULL,
    created_at  timestamptz NOT NULL,
    updated_at  timestamptz NOT NULL,
    CONSTRAINT ai_job_type_ck   CHECK (type IN ('SUMMARY', 'QUIZ')),
    CONSTRAINT ai_job_status_ck CHECK (status IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED'))
);
CREATE INDEX ai_job_status_run_after_idx ON ai_job (status, run_after);
-- 같은 노트·종류의 대기 작업은 하나뿐
CREATE UNIQUE INDEX ai_job_queued_uk ON ai_job (note_id, type) WHERE status = 'QUEUED';

CREATE TABLE ai_usage_day (
    usage_date  date PRIMARY KEY,               -- 태평양 시간 날짜
    calls       int  NOT NULL DEFAULT 0,
    regens      int  NOT NULL DEFAULT 0
);

CREATE TABLE ai_model_block (
    model          varchar(64) PRIMARY KEY,
    blocked_until  timestamptz NOT NULL
);

-- ---------------------------------------------------------------- Spring Session JDBC
-- org/springframework/session/jdbc/schema-postgresql.sql 과 같음 (spring.session.jdbc.initialize-schema=never)
CREATE TABLE SPRING_SESSION (
    PRIMARY_ID             CHAR(36) NOT NULL,
    SESSION_ID             CHAR(36) NOT NULL,
    CREATION_TIME          BIGINT   NOT NULL,
    LAST_ACCESS_TIME       BIGINT   NOT NULL,
    MAX_INACTIVE_INTERVAL  INT      NOT NULL,
    EXPIRY_TIME            BIGINT   NOT NULL,
    PRINCIPAL_NAME         VARCHAR(100),
    CONSTRAINT SPRING_SESSION_PK PRIMARY KEY (PRIMARY_ID)
);
CREATE UNIQUE INDEX SPRING_SESSION_IX1 ON SPRING_SESSION (SESSION_ID);
CREATE INDEX SPRING_SESSION_IX2 ON SPRING_SESSION (EXPIRY_TIME);
CREATE INDEX SPRING_SESSION_IX3 ON SPRING_SESSION (PRINCIPAL_NAME);

CREATE TABLE SPRING_SESSION_ATTRIBUTES (
    SESSION_PRIMARY_ID  CHAR(36)     NOT NULL,
    ATTRIBUTE_NAME      VARCHAR(200) NOT NULL,
    ATTRIBUTE_BYTES     BYTEA        NOT NULL,
    CONSTRAINT SPRING_SESSION_ATTRIBUTES_PK PRIMARY KEY (SESSION_PRIMARY_ID, ATTRIBUTE_NAME),
    CONSTRAINT SPRING_SESSION_ATTRIBUTES_FK FOREIGN KEY (SESSION_PRIMARY_ID) REFERENCES SPRING_SESSION (PRIMARY_ID) ON DELETE CASCADE
);
