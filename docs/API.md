# study-note API 명세 (v1.3)

작성: Leo · 2026-12-07 · 상태: **확정 (설계 회의 반영 2026-12-07)**
변경
- v1.3: 예시의 하루 상한 20·재생성 5(보수적 기본값), VALIDATION에 그 밖의 4xx 포함.
- v1.2: 오류 코드 `METHOD_NOT_ALLOWED`(405), `UNSUPPORTED_MEDIA_TYPE`(415) 추가, `VALIDATION` 범위 명시, 태그 순서(이름순) 명시.
- v1.1: Sean 리뷰 1차 반영. `summary DONE`은 항상 현재 본문 기준, `next` 검사 강화, 목록 `size` 상한, 태그 대소문자 규칙, 사용량에 기능별 차단(`summaryBlocked`·`quizBlocked`), `FORBIDDEN` 코드, 화면별 표에 삭제 추가. 이전 퀴즈를 다시 푸는 API는 두지 않는다(결과 화면 버튼 제거, Chloe 합의).
- v1.0: 퀴즈를 "현재 퀴즈(최근 READY)"와 "생성 상태(`quizGeneration`)"로 분리 — 다시 만들기가 실패해도 이전 퀴즈를 풀 수 있다. `expectedQuestionCount` 추가, CSRF 방식 확정, 본문 길이는 UTF-16, 화면별 API 표 보완.
- v0.1: 초안. · 구조·데이터 모델: `docs/ARCHITECTURE.md`

## 0. 공통

- 기본 경로 `/api`, 요청·응답 `application/json; charset=utf-8`, 필드는 camelCase.
- 시간은 UTC ISO 8601 문자열(`2026-12-07T08:00:00Z`). 화면 표시는 프론트가 한국 시간으로.
- 인증: `POST /api/auth/login` 외 모든 `/api/**`는 세션 쿠키 필요. 없으면 `401 UNAUTHENTICATED`.
- CSRF: GET 외 모든 요청에 쿠키 `XSRF-TOKEN` 값을 **요청할 때마다 쿠키에서 읽어** 헤더 `X-XSRF-TOKEN`으로 그대로 보낸다(로그인 포함, XOR 인코딩 없음). 로그인 후 토큰이 바뀌므로 값을 저장해 두지 않는다. 앱 시작 시 `GET /api/auth/me`를 부르면(401이어도) 쿠키가 생긴다.
- ID는 숫자(JSON number).

## 1. 오류

```json
{ "error": { "code": "NOTE_TOO_LONG", "message": "본문이 너무 깁니다.", "fields": null, "meta": { "length": 20512, "max": 20000 } } }
```

| HTTP | code | 언제 | meta / fields |
|---|---|---|---|
| 400 | `VALIDATION` | 필드 검증 실패, JSON 파싱 실패, 쿼리 값 형식 오류. 이 표에 없는 그 밖의 4xx(406, 413 등)도 이 코드(HTTP 상태는 원래 값) | `fields`: `{ "title": "필수 항목" }`(파싱 실패면 null) |
| 400 | `NOTE_TOO_LONG` | 본문이 최대 글자 수 초과 | `length`, `max` |
| 401 | `UNAUTHENTICATED` | 로그인 안 됨·세션 만료 | — |
| 401 | `INVALID_CREDENTIALS` | 아이디·비밀번호 틀림 | `remainingAttempts` |
| 429 | `TOO_MANY_ATTEMPTS` | 로그인 연속 실패로 차단 | `retryAfterSeconds` |
| 403 | `CSRF_INVALID` | CSRF 토큰 없음·불일치 | — |
| 403 | `FORBIDDEN` | 그 외 접근 거부(정상 사용에서는 안 남) | — |
| 405 | `METHOD_NOT_ALLOWED` | 지원하지 않는 HTTP 메서드 | — |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | JSON이 아닌 본문 | — |
| 404 | `NOT_FOUND` | 노트·퀴즈·시도 없음 | — |
| 409 | `QUIZ_NOT_READY` | READY가 아닌 퀴즈 id로 제출 | — |
| 429 | `AI_LIMIT_REACHED` | 생성 요청 시점에 이미 상한(앱 하루 상한, 재생성 상한, 구글 429 차단) | `reason`: `DAILY`/`REGEN`/`PROVIDER`, `resetAt` |
| 500 | `INTERNAL` | 예상 못한 오류 | — |

AI 생성이 **작업 도중** 실패하면 HTTP 오류가 아니라 요약·퀴즈의 `status`와 `failReason`으로 알린다(§5, §6).

`failReason` 값(요약·퀴즈 공통)

| 값 | 의미 | 함께 오는 status |
|---|---|---|
| `AI_LIMIT_REACHED` | 앱 하루 상한 또는 구글 429 | `LIMITED` |
| `AI_CONFIG_ERROR` | 키·권한(403)·모델 없음(404)·400 | `FAILED` |
| `AI_TEMPORARY` | 503·타임아웃(1회 재시도 후) | `FAILED` |
| `AI_INVALID_OUTPUT` | 형식·근거 검증이 재시도 후에도 실패 | `FAILED` |

`failReason`은 `summary`와 `quizGeneration`에 온다.

## 2. 로그인

### `POST /api/auth/login`
요청 `{ "username": "owner", "password": "..." }`
- 200 `{ "username": "owner" }` + 세션 쿠키
- 401 `INVALID_CREDENTIALS` (`meta.remainingAttempts`), 429 `TOO_MANY_ATTEMPTS` (`meta.retryAfterSeconds`), 400 `VALIDATION`
- `next` 이동은 프론트가 처리(서버는 관여 안 함). 허용: `/`로 시작하고, `//`로 시작하지 않고, 백슬래시(`\`)·제어 문자가 없는 경로. 아니면 `/`. 이동은 React Router `navigate`로만.

### `POST /api/auth/logout`
- 204. 세션 삭제.

### `GET /api/auth/me`
- 200 `{ "username": "owner" }`, 401 `UNAUTHENTICATED`. 앱 시작 시 로그인 확인 + CSRF 쿠키 받기 용도.

## 3. 노트

### `GET /api/notes?tag=<태그 이름>&page=0&size=20`
최신 수정순. `tag`가 없으면 전체. `tag`는 대소문자 무시. `size` 1~50(기본 20), 범위 밖이면 400 `VALIDATION`.
```json
{
  "items": [
    {
      "id": 12,
      "title": "JPA 영속성 컨텍스트",
      "tags": ["JPA", "Spring"],
      "preview": "엔티티를 영구 저장하는 환경. 1차 캐시, 변경 감지, 쓰기 지연…",
      "updatedAt": "2026-12-07T08:00:00Z",
      "summaryStatus": "DONE",
      "lastScore": { "score": 4, "total": 5 }
    }
  ],
  "page": 0, "size": 20, "totalItems": 37, "hasNext": true
}
```
- `preview`: 마크다운 기호를 지운 본문 앞 120자. `lastScore`: 시도 없으면 `null`.
- `tags`는 이름순(목록·상세 공통).
- 해당 태그 노트가 없으면 `items: []`(오류 아님).

### `POST /api/notes`
요청
```json
{ "title": "JPA 영속성 컨텍스트", "body": "# 영속성 컨텍스트\n...", "tags": ["JPA", "Spring"] }
```
태그는 대소문자 무시로 기존 태그와 맞추고, 있으면 기존 표시 이름을 쓴다(`jpa` 입력 → `JPA`).
검증: `title` 1~200자(앞뒤 공백 제거 후), `body` 1자 이상·`NOTE_BODY_MAX`(20,000) 이하(**UTF-16 길이** = JS `body.length`와 같은 기준), `tags` 0~10개·각 1~30자, 중복은 대소문자 무시 후 제거.
- 201 → `NoteDetail`(§3 상세와 같음). 요약은 자동으로 `PENDING`.
- 400 `VALIDATION` / `NOTE_TOO_LONG`

### `GET /api/notes/{id}`
200 `NoteDetail`
```json
{
  "id": 12,
  "title": "JPA 영속성 컨텍스트",
  "body": "# 영속성 컨텍스트\n...",
  "tags": ["JPA", "Spring"],
  "createdAt": "2026-12-06T10:00:00Z",
  "updatedAt": "2026-12-07T08:00:00Z",
  "summary": { "status": "DONE", "lines": ["…", "…", "…"], "failReason": null, "updatedAt": "2026-12-07T08:00:12Z" },
  "quiz": { "id": 31, "stale": false, "questionCount": 5 },
  "quizGeneration": { "status": "IDLE", "failReason": null, "expectedQuestionCount": 5 },
  "lastAttempt": { "id": 77, "score": 4, "total": 5, "at": "2026-12-07T09:00:00Z" },
  "summaryRegenerated": false
}
```
- `summary.status`: `PENDING`(대기·생성 중) / `DONE` / `FAILED` / `LIMITED`. `lines`는 DONE일 때만, 각 줄은 마크다운 가능. **`DONE`은 항상 현재 본문 기준**이다(생성 중 본문이 또 바뀌면 이전 결과는 버리고 `PENDING`을 유지한다).
- `quiz`: **지금 풀 수 있는 퀴즈**(가장 최근 READY). 한 번도 성공한 적 없으면 `null`. `stale`은 노트 본문이 이 퀴즈 생성 이후 바뀌었으면 `true`.
- `quizGeneration`: 새 퀴즈 만들기의 진행 상태. `status`: `IDLE`(진행 중인 생성 없음, 마지막 생성이 성공) / `GENERATING` / `FAILED` / `LIMITED`. `FAILED`·`LIMITED`는 다음 생성 요청이 오거나 성공할 때까지 유지. `expectedQuestionCount`: 새로 만들면 나올 문항 수(본문 800자 미만 3, 아니면 5, 서버 계산).
- 화면 상태 조합: `quiz == null` + `IDLE` → "퀴즈 풀기"(처음) / `quiz == null` + `GENERATING|FAILED|LIMITED` → 생성 중·실패·한도 / `quiz != null` + `GENERATING|FAILED|LIMITED` → 이전 퀴즈는 풀 수 있고, 다시 만들기 진행 중·실패·한도 안내를 함께 표시.
- `lastAttempt`: 이 노트의 모든 퀴즈 중 가장 최근 시도, 없으면 `null`.
- `summaryRegenerated`: 저장(POST/PUT) 응답에서만 의미. 본문이 바뀌어 요약을 다시 만들기 시작했으면 `true`. GET에서는 항상 `false`.
- 폴링: `summary.status == PENDING` 또는 `quizGeneration.status == GENERATING`이면 3초 간격으로 이 API를 다시 부른다. 둘 다 끝나면 멈춘다.

### `PUT /api/notes/{id}`
요청은 POST와 같음(전체 교체). 200 `NoteDetail`.
- 본문이 실제로 바뀐 경우에만 요약 재생성(`summaryRegenerated: true`, `summary.status: PENDING`), 현재 퀴즈는 `stale: true`가 된다. 제목·태그만 바뀌면 둘 다 그대로.
- 404, 400.

### `DELETE /api/notes/{id}`
204. 요약·퀴즈·시도도 함께 삭제. 404.

## 4. 태그

### `GET /api/tags`
노트가 1개 이상 있는 태그만, 이름순.
```json
{ "items": [ { "name": "JPA", "noteCount": 5 }, { "name": "PostgreSQL", "noteCount": 3 } ] }
```

## 5. 요약

요약은 노트 저장 시 자동으로 생긴다. 상태 조회는 `GET /api/notes/{id}`의 `summary`를 쓴다(별도 조회 API 없음).

### `POST /api/notes/{id}/summary/regenerate`
"다시 생성" 버튼. `FAILED`·`LIMITED`·`DONE`에서 가능(재생성 횟수에 셈). 이미 `PENDING`이면 아무것도 안 하고 현재 상태를 돌려준다.
- 202 `{ "status": "PENDING" }`
- 429 `AI_LIMIT_REACHED`(`reason`, `resetAt`) — 이때 요약 상태는 바뀌지 않는다.
- 404

## 6. 퀴즈

생성은 **비동기**다. 요청은 즉시 202로 끝나고, 화면은 상태를 폴링한다. 중간에 나갔다 와도 이어서 보인다.

### `POST /api/notes/{id}/quiz`
"퀴즈 풀기"(처음) 또는 "퀴즈 다시 만들기".
요청 `{ "regenerate": false }`
- `regenerate: false`: 현재 퀴즈(최근 READY)가 있으면 새로 만들지 않고 그대로 돌려준다(AI 호출 없음, `stale`이어도 그대로). 생성 중이면 그대로 돌려준다. 현재 퀴즈가 없으면 새로 만든다(재생성 횟수에 안 셈).
- `regenerate: true`: 새 퀴즈를 만든다(**요청 시점에** 재생성 횟수 +1). 만드는 동안과 실패해도 이전 퀴즈는 계속 풀 수 있다. 이전 퀴즈의 시도 기록은 남는다.
- 이미 생성 중이면 새로 만들지 않는다(두 번 눌러도 하나).
- 응답 본문은 아래 `GET`과 같은 `QuizView`. 새 생성을 시작했으면 202, 아니면 200.
- 429 `AI_LIMIT_REACHED`(`reason`, `resetAt`) — 이때 퀴즈·생성 상태는 바뀌지 않는다. 404.

### `GET /api/notes/{id}/quiz`
`QuizView`: 현재 퀴즈 + 생성 상태. 정답·해설·근거는 없다.
```json
{
  "noteId": 12,
  "quiz": {
    "id": 31,
    "stale": false,
    "questions": [
      { "index": 0, "question": "영속성 컨텍스트의 1차 캐시가 하는 일은?", "options": ["…", "…", "…", "…"] }
    ]
  },
  "quizGeneration": { "status": "IDLE", "failReason": null, "expectedQuestionCount": 5 }
}
```
- 현재 퀴즈가 없으면 `quiz: null`. `quizGeneration`은 상세 API와 같은 의미.
- 퀴즈 화면은 `quizGeneration.status == GENERATING` 동안 3초 간격으로 폴링한다. 생성이 끝나면 `quiz`가 새 퀴즈로 바뀐다. 풀던 중이면 화면을 바꾸지 말고 새 퀴즈가 준비됐다고 알린다(문구·위치는 DESIGN.md).

### `POST /api/quizzes/{quizId}/attempts`
요청 `{ "answers": [1, 0, 3, 2, 1] }` (문항 순서대로 고른 보기 번호 0~3, 길이 = 문항 수)
201
```json
{
  "id": 77,
  "quizId": 31,
  "noteId": 12,
  "score": 4,
  "total": 5,
  "at": "2026-12-07T09:00:00Z",
  "results": [
    {
      "index": 0,
      "question": "…",
      "options": ["…", "…", "…", "…"],
      "myAnswer": 1,
      "correctAnswer": 1,
      "correct": true,
      "explanation": "…",
      "evidence": "노트 원문 인용"
    }
  ]
}
```
- 400 `VALIDATION`(길이·범위), 404, 409 `QUIZ_NOT_READY`(READY가 아닌 퀴즈 id).
- 오래된(stale) 퀴즈나 이전 퀴즈도 제출을 받는다(풀던 중 노트가 바뀌어도 결과를 잃지 않게).

### `GET /api/attempts/{attemptId}`
결과 화면 새로고침용. 201 응답과 같은 본문. 404.

## 7. AI 사용량

### `GET /api/ai/usage`
```json
{
  "used": 12,
  "limit": 20,
  "regenUsed": 2,
  "regenLimit": 5,
  "resetAt": "2026-12-08T08:00:00Z",
  "blocked": false,
  "summaryBlocked": false,
  "quizBlocked": false,
  "blockedReason": null
}
```
- `resetAt`: 다음 태평양 시간 자정(UTC). 한국 시간 오후 5시(서머타임 기간 오후 4시).
- `summaryBlocked` / `quizBlocked`: 그 기능의 생성이 지금 막혔는지(하루 상한이면 둘 다 `true`, 구글 429는 그 모델을 쓰는 기능만). `blocked`: 둘 다 막혔을 때만 `true`(목록 배너용). `blockedReason`: 막힌 기능이 하나라도 있으면 `DAILY`(앱 하루 상한) / `PROVIDER`(구글 한도), 없으면 null.
- 재생성 남은 횟수 = `regenLimit - regenUsed`. `regenUsed`는 재생성 **요청 시점**에, `used`는 실제 AI 호출 시점(재시도 포함)에 센다.

## 8. 화면별로 쓰는 API

| 화면 | API |
|---|---|
| 로그인 | `GET /api/auth/me`, `POST /api/auth/login` |
| 목록 | `GET /api/notes?tag=`, `GET /api/tags`, `GET /api/ai/usage`(한도 안내 배너) |
| 작성/수정 | `GET /api/notes/{id}`(수정 시), `GET /api/tags`(태그 자동 완성), `POST /api/notes`, `PUT /api/notes/{id}`, `DELETE /api/notes/{id}`(하단 "노트 삭제") |
| 상세 | `GET /api/notes/{id}`(폴링), `POST …/summary/regenerate`, `POST …/quiz`, `DELETE /api/notes/{id}`, `GET /api/ai/usage` |
| 퀴즈 | `POST /api/notes/{id}/quiz`, `GET /api/notes/{id}/quiz`(폴링), `POST /api/quizzes/{quizId}/attempts` |
| 결과 | 제출 응답 또는 `GET /api/attempts/{attemptId}` |
| 공통 | 로그아웃 `POST /api/auth/logout` |
