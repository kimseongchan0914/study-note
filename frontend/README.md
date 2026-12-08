# frontend

React 18 + Vite + TypeScript + Tailwind + React Router + TanStack Query. 설계: `docs/ARCHITECTURE.md` 2장, `docs/API.md`, `docs/DESIGN.md`.

```bash
npm ci
npm run dev        # http://localhost:5173 — MSW 목 API로 동작(백엔드 없이)
VITE_MSW=off npm run dev   # MSW 끄고 /api 를 localhost:8080 으로 프록시
npm run build      # tsc + vite build → dist/
npm run test       # Vitest + Testing Library
npm run lint
```

## MSW 목 (개발 모드에서만)

- 운영 빌드에는 들어가지 않는다. `main.tsx`의 `import.meta.env.DEV` 분기가 빌드 때 제거되고, 서비스 워커 파일은 `public/`이 아니라 개발 서버가 `node_modules/msw`에서 바로 내준다.
- 메모리 DB(`src/mocks/db.ts`)에 노트 4개가 시드돼 있다. 새로고침하면 처음으로 돌아간다. 목 로그인: `owner` / `password`.
- 로그인 시나리오: 처음엔 로그인된 상태(메뉴 → 로그아웃하면 미로그인이 localStorage에 남음). 틀린 비밀번호는 401 `INVALID_CREDENTIALS`(남은 횟수), 연속 5번 틀리면 15분 동안 429 `TOO_MANY_ATTEMPTS`(새로고침하면 풀림).
- 시나리오 스위치: 주소 뒤에 `?mock=limited|failed|stale|slow|summary-blocked|quiz-blocked`. localStorage에 남아 화면을 옮겨도 유지되고, `?mock=default`로 끈다.
  - `limited` AI 하루 상한(사용량 blocked, 생성 요청 429, 진행 중 생성은 LIMITED)
  - `failed` 생성 도중 실패(요약 AI_TEMPORARY, 퀴즈 AI_INVALID_OUTPUT)
  - `stale` 현재 퀴즈가 모두 오래됨
  - `slow` 모든 응답 3.5초 지연(서버 깨우는 중)
  - `summary-blocked` / `quiz-blocked` 그 기능만 막힘(구글 한도, `blockedReason: PROVIDER`). 목록은 배너 없이 경고 색 사용량 줄
- 요약·퀴즈 생성은 4초 뒤 끝난다(폴링 확인용).

## 구조

- `src/api/client.ts` fetch 래퍼: GET 외 요청마다 쿠키 `XSRF-TOKEN`을 새로 읽어 `X-XSRF-TOKEN`으로, 오류는 `ApiError{status,code,message,fields,meta}`, 401 `UNAUTHENTICATED`면 `/login?next=<현재 경로>`.
- `src/api/types.ts` API.md 타입, `src/api/queries.ts` 쿼리 키 규칙과 `QueryClient` 기본값.
- 인증: `components/auth/RequireAuth.tsx`가 `/login` 밖 모든 화면을 감싸 `GET /api/auth/me`로 확인(CSRF 쿠키도 이때 받음), 미로그인은 `/login?next=<현재 경로>`. 로그인 성공 후 `lib/safeNext.ts`로 검사한 next로 React Router `navigate`만 쓴다.
- `src/lib/errors.ts` 오류 code·failReason → DESIGN.md 4장 문구, `src/lib/time.ts` 한국 시간 표시, `src/lib/safeNext.ts` `next` 검사.
- `src/components/ui/` Button, Chip(InputChip, Badge), Skeleton, Dialog, Banner, Spinner. `src/components/layout/` TopBar, Page, BottomBar, AppMenu.
- 디자인 토큰은 `tailwind.config.ts`(DESIGN.md 6장 역할 이름 그대로: `bg-surface`, `text-text-muted`, `bg-primary-soft`, `text-title` …).
