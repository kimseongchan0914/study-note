# study-note 아키텍처 (v1.2)

작성: Leo(테크 리드) · 2026-12-07 · 상태: **확정 (설계 회의 반영 2026-12-07)**
변경
- v1.2: Gemini 키 발급(무료 등급), 무료 RPD 미확인으로 AI_DAILY_LIMIT 기본 20·AI_DAILY_REGEN_LIMIT 기본 5. 배포 후 RPD 확인해 재조정.
- v1.1: Sean 리뷰 1차 반영(로그인 제한 IP 위조 방지·계정 전체 제한, ai_job 되돌림 유니크 충돌, 오래된 본문 요약 DONE 방지, Gemini 키 헤더 전달·공개 이미지 비밀 금지, CSRF·401 JSON, CSP, 태그 대소문자, reserveRegen 순서, 모델별 차단 표시, 정규화·프롬프트 규칙, 삭제된 노트 작업 처리).
- v1.0: 설계 회의(Jay·Lily·Max) 반영. 퀴즈 "현재 퀴즈 = 최근 READY + 생성 상태 분리", CSRF 방식, ai_job 제약, 사용량 집계 시점, Render·Neon 설정, 개발 순서 재편.
- v0.1: 초안.
근거: `docs/PRD.md` v1.0, Iris AI 설계(`AI-DESIGN`, 2026-12-07), Chloe 화면 요구(2026-12-07)
API 상세: `docs/API.md`

## 1. 기술 스택과 선택 이유

| 영역 | 선택 | 이유 | 버린 대안 |
|---|---|---|---|
| 백엔드 | Spring Boot 3.x + Kotlin, JDK 21, Gradle(Kotlin DSL) | 오너가 이미 다룸, 학습 비용 0 | Java(Kotlin 경험을 살림), Node/Nest(언어 하나 더) |
| DB | PostgreSQL 16 (배포: Neon 무료) | 무료 관리형, JSONB로 퀴즈 문항 저장 | MySQL(Neon 같은 무료 관리형 선택지 적음) |
| 접근 | Spring Data JPA + Flyway | 익숙한 JPA, 스키마는 마이그레이션 파일로 관리 | `ddl-auto=update`(운영 DB 스키마가 코드 따라 몰래 바뀜) |
| 세션 | Spring Security + Spring Session JDBC | Render 무료는 잠들면 재시작 → 메모리 세션이 날아감. DB에 두면 로그인 유지 | JWT(로그아웃·만료 처리 직접 구현, 1인 앱에 과함) |
| AI 호출 | Spring `RestClient`로 Gemini REST 직접 호출 | 재시도·타임아웃·429 처리를 우리가 쥠(무료 한도 보호), 의존성 적음 | Google Gen AI Java SDK(기본 재시도 끄기 등 설정 확인 부담) |
| 비동기 | DB 작업 테이블 + `@Scheduled` 워커 1개 | 재시작에도 작업이 안 사라짐, 4초 간격·한 번에 하나 보장 쉬움 | `@Async`(재시작 시 작업 유실), 메시지 큐(과함) |
| 프론트 | React 18 + Vite + TypeScript + Tailwind | 오너 결정 | — |
| 라우팅 | React Router | 표준 | — |
| 서버 상태 | TanStack Query | 폴링(`refetchInterval`)·캐시·로딩/오류 상태를 기본 제공 | 직접 `useEffect`+fetch(폴링·오류 처리 반복 코드) |
| 마크다운 | react-markdown + remark-gfm + rehype-sanitize → rehype-highlight (이 순서) | 원본 HTML을 렌더하지 않아 XSS 차단(`rehype-raw` 금지), 정리 후 코드 강조, 표·코드 블록 지원 | marked + DOMPurify(`dangerouslySetInnerHTML` 필요) |
| 목(mock) | MSW (메모리 DB + `?mock=limited\|failed\|stale\|slow` 시나리오 스위치) | 백엔드 완성 전 API.md 기준으로 프론트 병렬 개발, 상태별 화면을 바로 확인 | — |
| 테스트 | 백엔드 JUnit5 + Testcontainers(Postgres) + MockK + WireMock(Gemini), 프론트 Vitest + Testing Library | 실제 Postgres로 JSONB·잠금 검증 | H2(Postgres 문법 차이) |
| 배포 | GitHub Actions가 Docker 이미지 빌드 → GHCR(공개) → Render 무료 웹서비스가 이미지만 받음, Neon 무료 Postgres | 오너 결정, 한 서버. Render 512MB에서 이미지 빌드를 하지 않음 | Render에서 Dockerfile 빌드(메모리·시간 부족 위험) |

## 2. 레포 구조

```
study-note/
├─ backend/                      # Spring Boot (Gradle)
│  ├─ build.gradle.kts           # frontend 빌드 결과를 static/ 으로 복사하는 태스크 포함
│  └─ src/main/kotlin/com/studynote/
│     ├─ StudyNoteApplication.kt
│     ├─ common/                 # 오류 응답(ApiException, GlobalExceptionHandler), 시간(Clock), SPA 포워딩
│     ├─ auth/                   # SecurityConfig, LoginController, 로그인 시도 제한
│     ├─ note/                   # Note, NoteController, NoteService, NoteRepository, 미리보기 생성
│     ├─ tag/                    # Tag, TagController, TagRepository
│     ├─ summary/                # Summary, SummaryService
│     ├─ quiz/                   # Quiz, QuizAttempt, QuizService, QuizValidator(형식·근거 검증)
│     └─ ai/                     # AiClient(인터페이스), GeminiAiClient, FakeAiClient,
│                                #  AiUsageService(하루 상한·차단), AiJob/AiJobWorker
│  └─ src/main/resources/
│     ├─ application.yml
│     └─ db/migration/V1__init.sql ...
├─ frontend/                     # Vite + React
│  └─ src/
│     ├─ api/                    # client.ts(fetch 래퍼, 401·CSRF), types.ts(API.md 타입), queries.ts(쿼리 키 규칙)
│     ├─ lib/                    # errors.ts(오류 code → 화면 문구), time.ts(UTC → 한국 시간, resetAt 표시)
│     ├─ pages/                  # LoginPage, NoteListPage, NoteEditPage, NoteDetailPage, QuizPage, ResultPage
│     ├─ components/             # Markdown, TagChips, SummaryBox, QuizStatusBox, AiLimitNotice ...
│     │  └─ ui/                  # Button, Chip, Skeleton, Dialog 등 공통 기본 부품
│     ├─ mocks/                  # MSW 핸들러(API.md 예시 응답)
│     └─ main.tsx, router.tsx
├─ docs/                         # PRD, ARCHITECTURE, API, DESIGN, DEPLOY, RETRO
├─ eval/                         # Iris 평가셋(가상 노트 20개·채점 기준). 실제 노트는 eval/private/(.gitignore)
├─ Dockerfile                    # 멀티 스테이지: node 빌드 → gradle 빌드 → JRE 실행
└─ .github/workflows/            # Max
```

모듈 경계 규칙
- `controller → service → repository` 한 방향. 다른 도메인의 repository를 직접 쓰지 않고 그 도메인 service를 부른다.
- `note`는 `ai`를 직접 부르지 않는다. 노트 저장 시 `SummaryService.requestFor(note)`만 부르고, 그 안에서 작업을 큐에 넣는다.
- Gemini와 통신하는 코드는 `ai/GeminiAiClient` 한 곳뿐. 나머지는 `AiClient` 인터페이스만 안다.

한 서버 서빙
- `./gradlew build`가 `frontend`의 `npm ci && npm run build`를 실행하고 `dist/`를 `backend/build/resources/main/static`으로 복사한다. `-PskipFrontend`면 이 단계를 건너뛴다(CI 백엔드 잡용, 프론트는 별도 잡).
- `/actuator/health`는 인증 없이 열어 둔다(Render 헬스 체크). 다른 actuator 엔드포인트는 노출하지 않는다.
- `/api/**`가 아니고 파일도 아닌 경로(`/notes/3`, `/login`)는 `index.html`로 포워드(React Router가 처리).
- 로컬 개발은 Vite dev 서버(5173)가 `/api`를 8080으로 프록시. 같은 출처라 CORS 설정 없음.

## 3. 데이터 모델

```
note 1─* note_tag *─1 tag
note 1─1 summary
note 1─* quiz 1─* quiz_attempt
ai_job (summary/quiz 생성 작업)     ai_usage_day (하루 호출 수)     ai_model_block (구글 429로 막힌 모델)
spring_session, spring_session_attributes (Spring Session JDBC 표준 스키마, Flyway V1에 포함 — 자동 생성 끔)
```

| 테이블 | 컬럼 | 비고 |
|---|---|---|
| `note` | `id bigserial PK`, `title varchar(200) not null`, `body text not null`(최대 20,000자, **UTF-16 길이** 기준 = JS `string.length`와 같음), `body_hash char(64) not null`, `preview varchar(120) not null`, `created_at`, `updated_at timestamptz not null` | `body_hash`=SHA-256(본문). 요약 재생성·퀴즈 오래됨 판단에 씀. `preview`는 저장 시 마크다운 기호를 지운 앞 120자. 인덱스 `(updated_at desc)` |
| `tag` | `id bigserial PK`, `name varchar(30) not null` | 유니크는 **`lower(name)` 인덱스 하나뿐**. 저장 시 앞뒤 공백 제거 후 대소문자 무시로 기존 태그를 찾고, 있으면 **기존 표시 이름**을 쓴다(`jpa`로 입력해도 `JPA`에 붙음). 없으면 입력 그대로 생성. `?tag=` 필터도 대소문자 무시 |
| `note_tag` | `note_id FK on delete cascade`, `tag_id FK`, PK(`note_id`,`tag_id`) | 인덱스 `(tag_id)`. 노트 하나 최대 태그 10개 |
| `summary` | `note_id PK FK cascade`, `status varchar(16)`, `lines jsonb null`, `fail_reason varchar(32) null`, `source_hash char(64)`, `updated_at` | status: `PENDING`/`DONE`/`FAILED`/`LIMITED`. `source_hash`=요약 만들 때의 `body_hash` |
| `quiz` | `id bigserial PK`, `note_id FK cascade`, `status varchar(16)`, `questions jsonb null`, `fail_reason`, `source_hash char(64)`, `created_at`, `updated_at` | status: `GENERATING`/`READY`/`FAILED`/`LIMITED`. **현재(풀 수 있는) 퀴즈 = 가장 최근 `READY` 행.** **생성 상태 = 가장 최근 행이 현재 퀴즈보다 새것이고 `READY`가 아니면 그 행의 상태, 아니면 `IDLE`.** 그래서 다시 만들기가 실패·한도 초과로 끝나도 이전 퀴즈는 계속 풀 수 있다. 인덱스 `(note_id, id desc)`, `(note_id, status, id desc)` |
| `quiz_attempt` | `id bigserial PK`, `quiz_id FK cascade`, `answers jsonb`(int 배열), `score int`, `total int`, `created_at` | 인덱스 `(quiz_id, created_at desc)`. 노트의 최근 점수 = 그 노트 모든 퀴즈의 최신 시도 |
| `ai_job` | `id bigserial PK`, `type varchar(16)`(`SUMMARY`/`QUIZ`), `note_id FK on delete cascade`, `target_id`(quiz id 등), `status`(`QUEUED`/`RUNNING`/`DONE`/`FAILED`), `attempts int`, `run_after timestamptz`, `last_error varchar(64) null`, `created_at`, `updated_at` | 인덱스 `(status, run_after)`. **부분 유니크 `(note_id, type) WHERE status = 'QUEUED'`** — 같은 노트·종류의 대기 작업은 하나뿐 |
| `ai_usage_day` | `usage_date date PK`(태평양 시간 날짜), `calls int`, `regens int` | `INSERT … ON CONFLICT (usage_date) DO UPDATE SET calls = calls + 1 WHERE ai_usage_day.calls < :limit RETURNING calls` 한 문장으로 예약(행 없음도 처리). 반환 없음 = 거절 |
| `ai_model_block` | `model varchar(64) PK`, `blocked_until timestamptz` | 구글 429 이후 다음 태평양 자정까지 |

`questions` JSONB 한 문항: `{ "question", "options": [4], "answerIndex": 0..3, "explanation", "evidence" }`
API 응답에서는 `answerIndex`·`explanation`·`evidence`를 빼고 준다(시도 제출 응답에서만 공개).

상태 판단
- 퀴즈 `stale` = 현재 퀴즈(최근 READY)의 `source_hash != note.body_hash`.
- 생성할 문항 수(`expectedQuestionCount`) = 본문 UTF-16 길이 800 미만이면 3, 아니면 5. 서버가 계산해 API로 준다.
- 노트 수정 시 `body_hash`가 바뀌었을 때만 요약 재생성 작업을 넣는다(제목·태그만 바꾸면 안 함).

## 4. 비동기 요약·퀴즈 생성

```
[저장/생성 요청] → summary(PENDING) 또는 quiz(GENERATING) 행 + ai_job(QUEUED) 한 트랜잭션 → 즉시 응답
   (재생성 요청이면 이 시점에 regens+1 — 막히면 429, 행·작업을 만들지 않음)
[AiJobWorker @Scheduled 1초]
   → ① 직전 AI 호출 후 AI_MIN_INTERVAL_MS(4초)가 안 지났으면 **작업을 집지 않고** 이번 틱 종료 (집은 뒤 되돌리지 않음 — QUEUED 유니크 충돌 방지)
   → ② QUEUED 1건(run_after ≤ now)을 SELECT … FOR UPDATE SKIP LOCKED 로 집어 RUNNING
   → ③ 노트가 삭제됐으면 작업을 조용히 DONE 처리하고 끝
   → ④ AiUsageService.reserveCall() ─ 거절 → 상태 LIMITED, 작업 종료
   → ⑤ AiClient 호출(타임아웃 25초) → 검증 → summary/quiz 행 갱신(아래 "결과 쓰기 규칙")
   한 작업 안의 재시도·근거 재요청도 호출 사이 4초 간격을 지키고, 호출마다 ④를 거친다.
[프론트] 상세·퀴즈 화면이 summary PENDING 또는 quizGeneration GENERATING 동안 3초 간격 GET 폴링
```

집계 시점(확정)
- `regens`(재생성 횟수): **API 요청 시점**에 센다. 요약 "다시 생성", 퀴즈 "다시 만들기"(`regenerate: true`).
- `calls`(AI 호출 수): **워커가 실제로 Gemini를 부르기 직전**에 센다. 형식 재시도·근거 재요청·429 백오프 재시도도 각각 1회.

동시성
- 같은 노트·종류의 대기 작업은 부분 유니크 인덱스로 하나뿐. 이미 있으면 새로 넣지 않고 그 작업을 재사용(연속 저장 시 호출 1회).
- 퀴즈 `POST`는 `note` 행을 `SELECT … FOR UPDATE`로 잡고 생성 중 여부를 확인 → 두 번 눌러도 퀴즈 행·작업이 하나만 생긴다.
- 요약 워커는 **실행 시점의 노트 본문**으로 요약하고 그 본문의 해시를 결과의 `source_hash`로 쓴다. 퀴즈도 실행 시점 본문과 해시를 쓴다.
- 시작 시 `RUNNING`으로 남은 작업(재시작으로 끊김): 같은 노트·종류의 `QUEUED`가 이미 있으면 되돌리지 않고 `DONE`(`last_error='SUPERSEDED'`)으로 끝낸다. 없으면 `QUEUED`로 되돌린다.

결과 쓰기 규칙(오래된 결과가 최신 상태를 덮지 않게)
- 요약: 결과의 `source_hash == 지금 note.body_hash`일 때만 `DONE`(또는 FAILED·LIMITED)을 쓴다. 다르면(실행 중 본문이 또 바뀜) 결과를 버리고 `summary`는 `PENDING`으로 둔다 — 본문 변경 때 넣은 대기 작업이 최신 본문으로 다시 만든다. 따라서 **`summary.status == DONE`이면 항상 현재 본문 기준**이다.
- 퀴즈: 결과는 그 퀴즈 행에만 쓴다(READY/FAILED/LIMITED). 본문이 그사이 바뀌었으면 READY로 저장하되 `stale`로 보인다(퀴즈는 버튼으로만 재생성).
- 노트가 삭제됐으면(행 갱신 대상 없음) 예외 없이 작업을 끝낸다.
- Render 무료가 잠들어 있어도 작업은 요청으로 생기고 그 요청이 서버를 깨우므로 문제없다.
- 재시도·근거 재생성 호출도 각각 `reserve()`로 1회씩 센다(Iris 규칙).
- 예비 퀴즈 모델(`GEMINI_QUIZ_FALLBACK_MODEL`)은 값이 있을 때만, 퀴즈 모델 429에서 한 번 사용.

퀴즈 검증(`QuizValidator`, Iris 설계 §3 그대로)
1. 형식: 파싱, 문항 수(본문 800자 미만 3, 아니면 5), 보기 4개·정규화 후 중복 없음, `answerIndex` 0~3, 빈 필드 없음.
2. 근거: `evidence`를 `PlainText.normalize()` 후 20자 이상이며, 같은 함수로 정규화한 본문에 부분 문자열로 존재.
3. 형식 실패 → 같은 요청 1회 재시도. 근거 실패 문항만 → 그 수만큼 1회 재요청(통과 문항을 프롬프트에 넣음). 그래도 실패 → 퀴즈 전체 `FAILED`(`AI_INVALID_OUTPUT`).

## 5. 로그인

- 계정은 환경변수 `APP_OWNER_USERNAME`, `APP_OWNER_PASSWORD_HASH`(BCrypt). DB에 사용자 테이블 없음.
- `POST /api/auth/login`(JSON) 성공 시 세션 생성, 쿠키 `SESSION`: `HttpOnly`, `Secure`(운영), `SameSite=Lax`, 만료 14일(마지막 사용 기준 연장).
- `/api/auth/login`, `/api/auth/me`(미인증이면 401이지만 CSRF 쿠키는 받음), `/actuator/health`, 정적 파일·SPA 경로를 뺀 `/api/**`는 인증 필요. 미인증은 401 JSON(리다이렉트 아님).
- 로그인 시도 제한(두 겹, 둘 중 하나라도 걸리면 429 `TOO_MANY_ATTEMPTS`):
  - IP별: 연속 실패 5회 → 15분 차단.
  - **계정 전체(IP 무관)**: 최근 1시간 실패 20회 → 15분 잠금. IP를 위조해도 무차별 대입이 막힌다.
  - 클라이언트 IP: `ClientIpResolver`가 ① `CF-Connecting-IP`(Render 앞단 Cloudflare가 채우는 실제 IP, 위조 시 Cloudflare가 403. IPv4/IPv6 모양이 아니면 무시) → ② 없으면 `X-Forwarded-For`의 **맨 오른쪽 값**(신뢰 프록시 1단 구성용) → ③ 없으면 `remoteAddr`. 어느 출처든 결과는 소문자로 맞춘다(`Locale.ROOT`, IPv6 대소문자 차이로 키가 갈리지 않게. `::` 등 압축 형식은 정규화하지 않음). Render에서는 XFF 맨 오른쪽이 Render 내부 주소(10.x)라 ①이 필요하다(#19, DEPLOY.md §6). 맨 왼쪽 값은 클라이언트가 위조할 수 있으므로 쓰지 않는다. `server.forward-headers-strategy`는 `none`(Spring이 왼쪽 값을 쓰거나 헤더를 지우지 않게. 쿠키 Secure는 `APP_COOKIE_SECURE`로 정하므로 스킴 감지 불필요).
  - 카운터는 메모리에 있어 **서버 재시작(Render 잠듦 포함) 시 초기화**된다. 1인 앱의 위험으로 받아들이고, 비밀번호는 16자 이상 무작위로 쓰도록 DEPLOY.md에 적는다.
- 세션 만료 정리: `spring.session.jdbc.cleanup-cron = "0 */10 * * * *"`(10분).
- 세션 고정 방지: 로그인 시 세션 ID 교체(Spring Security 기본).
- CSRF(확정, Jay·Lily 합의):
  - `CookieCsrfTokenRepository.withHttpOnlyFalse()`(쿠키 `XSRF-TOKEN`) + **`CsrfTokenRequestAttributeHandler`**(BREACH XOR 처리 안 함 → 쿠키 값을 헤더에 그대로 보내면 됨).
  - 지연 로딩 때문에 쿠키가 안 생기는 문제를 막으려고 **매 요청 토큰을 로드하는 필터**(`CsrfCookieFilter`, `csrfToken.token` 접근)를 둔다. `GET /api/auth/me`가 앱 시작 시 이 쿠키를 받는 지점.
  - 프론트는 GET 외 모든 요청마다 **그때그때 쿠키에서** `XSRF-TOKEN`을 읽어 `X-XSRF-TOKEN` 헤더로 보낸다(로그인 후 토큰이 바뀌므로 저장해 두지 않는다). 로그인 요청 포함.
- 세션 만료 후 원래 화면 복귀: 프론트가 401을 받으면 `/login?next=<현재 경로>`로 이동, 로그인 성공 후 `next`로 이동. `next`는 `/`로 시작하고, `//`로 시작하지 않으며, 백슬래시(`\`)와 제어 문자가 없는 경로만 허용(프론트에서 검사, 아니면 `/`). 이동은 React Router `navigate`로만 한다(`window.location` 금지).

## 6. AI 사용 상한(F9)

- `AiUsageService.reserveCall()`(워커, 호출 직전): 태평양 시간 오늘 날짜로 `INSERT INTO ai_usage_day(usage_date, calls, regens) VALUES (:d, 1, 0) ON CONFLICT (usage_date) DO UPDATE SET calls = ai_usage_day.calls + 1 WHERE ai_usage_day.calls < :limit RETURNING calls` → 반환 행 없으면 거절.
- 생성 요청(API) 시점 순서: ① `checkAvailable(model)` — 오늘 `calls >= limit`이거나 해당 기능 모델이 차단돼 있으면 429 `AI_LIMIT_REACHED`(재생성 횟수는 줄지 않음). ② 재생성 요청일 때만 `reserveRegen()` — 같은 ON CONFLICT 방식으로 `regens < AI_DAILY_REGEN_LIMIT`일 때만 +1, 거절이면 429(`reason: REGEN`). 처음 생성 요청은 ①만.
- 모델별 `ai_model_block.blocked_until > now()`이면 호출 안 함. 요약 모델과 퀴즈 모델은 따로 막힐 수 있으므로 `GET /api/ai/usage`는 `summaryBlocked`, `quizBlocked`를 따로 주고, `blocked`는 둘 다 막혔을 때만 `true`(API.md §7).
- 구글 429: 1회 백오프 재시도 후에도 429면 해당 모델을 다음 태평양 자정까지 차단, 상태 `LIMITED`.
- `resetAt` = 다음 태평양 자정을 UTC ISO로(프론트가 한국 시간으로 표시).
- 결제 수단 없는 프로젝트의 키만 쓴다. 코드에 유료 전용 모델·경로 없음. 모델 이름은 환경변수만.
- 로컬·CI·테스트는 `AI_PROVIDER=fake` 기본값 → `FakeAiClient`가 고정 응답을 준다(무료 한도를 개발로 쓰지 않게). 운영만 `gemini`.

## 7. 오류 응답 형식

모든 API 오류는 같은 모양:

```json
{ "error": { "code": "VALIDATION", "message": "제목을 입력하세요.", "fields": { "title": "필수 항목" }, "meta": {} } }
```

- `code`: 프론트가 문구를 고르는 기준(고정 목록, API.md §1). `message`: 개발용 기본 문구. `fields`: 검증 오류일 때만. `meta`: 코드별 추가 값(예: `NOTE_TOO_LONG`의 `length`, `max`, `AI_LIMIT_REACHED`의 `resetAt`).
- `GlobalExceptionHandler` 한 곳에서 만든다. 예상 못한 예외는 500 `INTERNAL` + 로그(본문·키는 로그에 안 남김).
- Security 필터에서 나는 오류도 같은 JSON으로: `AuthenticationEntryPoint` → 401 `UNAUTHENTICATED`, `AccessDeniedHandler`에서 `CsrfException` → 403 `CSRF_INVALID`(그 외 403은 `FORBIDDEN`). 둘 다 같은 `ErrorResponseWriter`를 쓴다.

## 8. 환경 변수

| 이름 | 예/기본값 | 설명 |
|---|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://<neon-host>/studynote?sslmode=require` | 비밀. Neon **직접 연결** 주소(풀러 주소를 쓸 땐 `&prepareThreshold=0` 필요) |
| `SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE` | `4` | Neon 무료 연결 수 고려(3~5) |
| `SPRING_DATASOURCE_HIKARI_CONNECTION_TIMEOUT` | `30000` | Neon이 잠들었다 깨는 시간 고려 |
| `JAVA_TOOL_OPTIONS` | `-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -Xss512k -XX:TieredStopAtLevel=1` | Render 무료 0.1 CPU/512MB. Dockerfile에 고정 |
| `PORT` | Render가 넣음(기본 `10000`) / 로컬 `8080` | `server.port`가 따른다. 직접 넣지 않는다 |
| `SPRING_DATASOURCE_USERNAME` / `_PASSWORD` | — | 비밀 |
| `APP_OWNER_USERNAME` | — | 로그인 아이디 |
| `APP_OWNER_PASSWORD_HASH` | `$2a$10$...` | BCrypt 해시, 비밀 |
| `APP_COOKIE_SECURE` | `true`(운영) / `false`(로컬) | |
| `AI_PROVIDER` | `fake` | 운영만 `gemini`. CI 워크플로 env에 `fake` 고정 |
| `GEMINI_API_KEY` | — | 비밀, Render에만 |
| `GEMINI_SUMMARY_MODEL` | `gemini-3.5-flash-lite` | |
| `GEMINI_QUIZ_MODEL` | `gemini-3.6-flash` | |
| `GEMINI_QUIZ_FALLBACK_MODEL` | 빈 값(끔) | 평가셋 결과로 결정 |
| `AI_DAILY_LIMIT` | `20` | 무료 RPD를 아직 모름(2026-12-08, AI Studio는 사용 기록 전 숫자를 보여 주지 않음) → 보수적 기본값 20. 배포 후 RPD가 보이면 min(50, RPD의 80%)로 다시 맞춘다(Iris) |
| `AI_DAILY_REGEN_LIMIT` | `5` | 요약 다시 생성 + 퀴즈 다시 만들기 합산 |
| `AI_MIN_INTERVAL_MS` | `4000` | 연속 호출 최소 간격 |
| `AI_TIMEOUT_MS` | `25000` | |
| `NOTE_BODY_MAX` | `20000` | 본문 최대 글자 수(UTF-16 길이) |

레포에는 `.env.example`(값 없이 이름만)만 둔다. `.env`, `eval/private/`(오너 실제 노트)은 `.gitignore`. `eval/notes/`는 가상 노트라 레포에 둔다(#20, Leo 결정).

공개 이미지(GHCR)와 비밀
- 비밀 값은 **런타임 환경변수로만**(Render 대시보드) 넣는다. Dockerfile의 `ARG`·`ENV`, 빌드 인자, `application*.yml`에 비밀 금지.
- `.dockerignore`에 `.env*`(단 `.env.example` 제외), `eval/`, `.git/`, `**/node_modules`, `**/build`를 넣는다.
- CI 빌드 로그에 환경변수를 출력하지 않는다.

## 9. 보안 체크

- 마크다운: `rehype-sanitize` 기본 스키마, 원본 HTML 렌더 안 함, 링크는 `target=_blank rel="noopener noreferrer"`.
- Gemini API 키는 **`x-goog-api-key` 요청 헤더로만** 보낸다. URL(`?key=`)에 넣지 않는다(예외 메시지·접근 로그에 URL이 남음). `RestClient` 요청·응답 로깅을 켜지 않는다.
- 보안 헤더: Spring Security 기본 헤더 + CSP `default-src 'self'; script-src 'self'; style-src 'self' https://cdn.jsdelivr.net; font-src 'self' https://cdn.jsdelivr.net; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. jsDelivr는 DESIGN의 Pretendard 글꼴용. 프론트는 인라인 `<script>`를 쓰지 않는다(Vite 빌드 기본).

## 9-1. 텍스트 정규화와 프롬프트 규칙

- `PlainText.normalize(markdown)` 하나를 미리보기(`preview`)·근거 검증·근거 비교에 같이 쓴다. 순서: 코드 펜스 줄(```` ``` ````·`~~~`) 제거(안의 코드는 남김) → 인라인 코드 백틱 제거 → 이미지 `![alt](url)` → alt, 링크 `[text](url)` → text → HTML 태그 제거 → 줄 앞 `#`·`>`·목록 기호(`-`,`*`,`+`,`1.`)·표 구분선 제거, 표 `|` → 공백 → 강조 기호 `*`,`_`,`~` 제거 → 모든 공백 연속을 공백 하나로, 앞뒤 trim. 대소문자는 바꾸지 않는다. 단위 테스트로 고정.
- `preview` = `normalize(body)` 앞 120자(UTF-16).
- 프롬프트 원문은 코드와 함께 `backend/src/main/resources/prompts/summary.txt`, `quiz.txt`에 둔다(레포가 정본). 핵심 규칙: 노트에 쓰인 내용만으로 묻고 답한다, 노트에 없는 사실은 보기·해설에도 넣지 않는다, `evidence`는 노트 문장을 고치지 않고 그대로 복사한다, 한국어로 쓴다, 요약은 3~5개 문장. 퀴즈 재요청 때는 이미 통과한 문항을 함께 넣어 중복을 피하게 한다.
- 모델 선택·평가셋·한도 판단의 근거는 Iris의 AI 설계이며, 레포 `docs/AI.md`에 요약해 둔다(Iris 담당).
- 노트 본문·API 키를 로그에 남기지 않는다(Gemini 오류 로그는 상태 코드와 오류 이름만).
- 무료 등급 입력은 구글 제품 개선에 쓰일 수 있음 → README·DEPLOY·로그인 화면에 고지(Chloe 시안).

## 10. 개발 순서 (확정)

API.md를 계약으로 삼아 백엔드(Jay)와 프론트(Lily)가 동시에 진행한다. 프론트는 MSW 목(메모리 DB + 시나리오 스위치)으로 먼저 만들고, 백엔드가 붙으면 목을 끈다.
**각 P 단계의 완료 조건에 375px·PC 점검(가로 스크롤 없음, 퀴즈 버튼 48px)이 포함된다.**

| 단계 | 백엔드 (Jay) | 프론트 (Lily) | 선행 |
|---|---|---|---|
| 0 | (Max) CI(백엔드 `-PskipFrontend`, `AI_PROVIDER=fake`), Dockerfile, GHCR 이미지 푸시, 한 서버 빌드 태스크 | — | — |
| 1 | B1 뼈대: Gradle, Flyway V1(Spring Session 테이블 포함), 오류 형식, SPA 포워딩, `/actuator/health`, Testcontainers | P1 뼈대: Vite, Tailwind, Router, API 클라이언트(401·CSRF), `lib/errors.ts`·`lib/time.ts`, `components/ui/`, MSW(메모리 DB·시나리오), 공통 레이아웃 | 0 |
| 2 | B2 로그인(F1): Security, CSRF 필터, 401·403 JSON, Session JDBC, 시도 제한(IP·계정), CSP | P2 로그인 화면, 라우트 가드, next 복귀 | 1 |
| 3 | B3 노트·태그 CRUD(F2~F4), 미리보기, 길이 제한(UTF-16) | P3a 목록(태그 칩)·상세(마크다운 렌더러) | 1 |
| 3' | — | P3b 작성/수정(미리보기 탭, 태그 입력, 길이 안내, 이탈 경고) | P3a |
| 4 | B4 AI 기반: AiClient 인터페이스 + **FakeAiClient**, AiUsageService, ai_job 워커, `/api/ai/usage` | — | 1 |
| 5 | B5 요약(F5): **GeminiAiClient(WireMock 테스트)**, 저장 시 작업, 다시 생성 | P5 상세 요약 상태(스켈레톤·실패·한도)·폴링 + 사용량·한도 안내(옛 P4 합침) | 3, 4 |
| 6 | B6 퀴즈 생성(F6): 스키마, QuizValidator, 근거 재생성, 현재 퀴즈/생성 상태 분리, stale | P6 퀴즈 화면(한 문항씩, 생성 중·실패·오래됨·이전 퀴즈 풀기) | 5 |
| 7 | B7 시도 제출·채점(F7), 최근 점수 | P7 결과 화면, 상세·목록 최근 점수 | 6 |
| 8 | (Max) Render+Neon 배포, DEPLOY.md · (Iris) 평가셋 20개 | P8 최종 점검(전 화면 375px·PC) | 7 |

- 3과 4는 동시에 가능. B2와 B3도 서로 독립(인증 없이 먼저 개발 후 붙임).
- 오너 할 일: B5 시작 전 Gemini API 키 발급(결제 수단 없는 프로젝트) + AI Studio에서 두 모델 무료 RPD 확인.

## 11. 열린 질문

1. `AI_DAILY_LIMIT` 최종값과 예비 퀴즈 모델 사용 여부 — 키 발급 후 Iris가 확인.
2. Gemini 구조화 출력 요청의 정확한 필드 이름(`generateContent`의 응답 스키마 지정) — B6에서 공식 문서 예시로 확인.
3. Neon 무료 DB도 미사용 시 잠듦(첫 연결 수백 ms~수 초). Render 깨어남과 겹쳐 첫 접속 지연이 조금 더 늘 수 있음 — 오너가 받아들인 지연 범위로 봄.
