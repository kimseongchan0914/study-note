# 배포

대상: **Render 무료 웹 서비스(Docker) + Neon 무료 Postgres + Gemini API 무료 등급.** 비용 0원.

- 유료 플랜을 고르지 않고 **결제 수단(카드)을 어디에도 등록하지 않는다.** 아래 절차 중 카드 입력 화면이 나오면 거기서 멈추고 개발 담당(Max)에게 알린다. 이 문서의 절차는 카드 없이 끝나도록 짰다.
- 서비스 한도·숫자는 2026-12 각 회사 문서 기준이다. 바뀔 수 있으니 화면에 보이는 값이 우선이다.

---

## 0. 오너가 할 일 (이것만 하면 된다)

오너가 직접 하는 일은 셋뿐이다: **① 계정 만들기 → ② 키·비밀 넣기 → ③ 완성된 데모 확인.** 나머지(코드, Dockerfile, 설정)는 레포에 이미 있다.
값은 이 문서·채팅·이슈·PR 어디에도 붙여 넣지 않는다. 오너가 각 서비스 화면에 **직접** 넣는다.

### ① 계정 만들기 (약 15분)

1. **Neon 가입**: <https://neon.com> → *Sign up* → GitHub 또는 Google로 가입. 플랜을 물으면 **Free**.
   - 끝났는지: Neon 콘솔(Projects 화면)이 보인다.
2. **Neon 프로젝트 만들기**: *New Project* →
   - Project name: `study-note`
   - Postgres version: 기본값(16 이상이면 됨)
   - Region: **AWS Asia Pacific (Singapore)** (Render 싱가포르와 가깝게)
   - *Create project*.
   - 끝났는지: 프로젝트 대시보드에 *Connect* 버튼이 보인다.
3. **Render 가입**: <https://render.com> → *Get Started* → **GitHub으로 가입**(레포 연결이 쉬움). 카드 입력을 묻지 않는다. 묻는다면 멈추고 알린다.
   - 끝났는지: Render 대시보드(*Overview*)가 보인다.
4. **Gemini API 키 만들기**: <https://aistudio.google.com/apikey> → Google 로그인 → *Create API key* → 새 프로젝트로 만들기. **결제(Billing) 설정은 하지 않는다**(무료 등급 유지).
   - 키는 화면에서 복사만 해 두고 어디에도 저장·공유하지 않는다(비밀번호 관리자는 괜찮음).
   - 무료 등급에서는 입력이 Google 서비스 개선에 쓰일 수 있다 → [AI.md](AI.md).
5. **로그인 비밀번호와 해시 만들기**: 아래 [로그인 계정](#로그인-계정) 절차대로 16자 이상 무작위 비밀번호를 만들고, `htpasswd`로 BCrypt 해시(`$2y$10$...`)를 만든다. 비밀번호는 비밀번호 관리자에, 해시는 ②에서 Render에 넣는다.

### ② 키·비밀 넣기 (약 15분 + 첫 빌드 10분 안팎)

6. **Neon 연결 정보 보기**: Neon 프로젝트 → *Connect* → 
   - Branch `main`, Database `neondb`, Role `neondb_owner`(기본값 그대로)
   - **Connection pooling 스위치를 끈다**(직접 연결 주소. 주소에 `-pooler`가 없어야 한다)
   - 보이는 연결 문자열 모양: `postgresql://<사용자>:<비밀번호>@<호스트>/<DB이름>?sslmode=require&channel_binding=require`
   - 이것을 아래 세 값으로 **나눠서** 넣는다(그대로 넣으면 앱이 못 읽는다):

   | Render 변수 | 넣는 값 | 예시 형식(실제 값 아님) |
   |---|---|---|
   | `SPRING_DATASOURCE_URL` | `jdbc:postgresql://` + `<호스트>/<DB이름>` + `?sslmode=require` | `jdbc:postgresql://ep-xxxx-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require` |
   | `SPRING_DATASOURCE_USERNAME` | `<사용자>` | `neondb_owner` |
   | `SPRING_DATASOURCE_PASSWORD` | `<비밀번호>` | `npg_...` |

   (`channel_binding=require`는 넣지 않아도 된다. `sslmode=require`는 꼭 넣는다.)
7. **Render 웹 서비스 만들기**: Render 대시보드 → *+ New* → **Web Service** →
   - *Git Provider* → GitHub 연결 → 레포 `kimseongchan0914/study-note` 선택(권한 창에서 이 레포만 허용해도 됨)
   - Name: `study-note` (주소가 `https://study-note-xxxx.onrender.com` 처럼 정해진다)
   - Language(Runtime): **Docker** (레포 루트의 `Dockerfile`을 자동으로 찾는다)
   - Branch: `main`, Region: **Singapore**
   - Instance Type: **Free** ← 꼭 확인. 다른 것을 고르면 요금이 나온다
   - *Advanced* → Health Check Path: `/actuator/health/liveness`, Auto-Deploy: **After CI Checks Pass**(없으면 *On Commit*)
8. **환경변수 넣기**: 같은 화면의 *Environment Variables*(또는 만든 뒤 서비스 → *Environment*)에서 *Add Environment Variable* 로 아래를 하나씩 넣는다. 이름은 **한 글자도 다르지 않게**.

   | 이름 | 넣는 값 |
   |---|---|
   | `SPRING_DATASOURCE_URL` | 6번 표 |
   | `SPRING_DATASOURCE_USERNAME` | 6번 표 |
   | `SPRING_DATASOURCE_PASSWORD` | 6번 표 |
   | `APP_OWNER_USERNAME` | 로그인 아이디(원하는 영문) |
   | `APP_OWNER_PASSWORD_HASH` | 5번에서 만든 해시 `$2y$10$...` (**평문 비밀번호 아님**) |
   | `GEMINI_API_KEY` | 4번 키 |
   | `APP_COOKIE_SECURE` | `true` |
   | `AI_PROVIDER` | `gemini` |

   나머지(`AI_DAILY_LIMIT` 등)는 넣지 않으면 기본값으로 돈다. 넣을 거면 숫자를 넣고, **빈 칸으로 두지 않는다**(빈 숫자 변수는 기동 실패, [환경변수 표](#3-환경변수-표) 참고).
9. *Create Web Service*(또는 *Save Changes* → *Deploy*) → 첫 빌드가 시작된다. 서비스 → *Events*/*Logs*에서 진행이 보인다. 프론트·백엔드 빌드에 5~10분, 기동에 몇 분 걸린다.
   - 끝났는지: 서비스 화면 위쪽 상태가 **Live**(초록)가 된다.

### ③ 완성 데모 확인 (약 10분)

10. 브라우저로 `https://<서비스이름>.onrender.com/actuator/health` → `{"status":"UP",...}` 이면 앱과 DB가 연결된 것. (잠들어 있었다면 첫 응답까지 1분 이상 걸릴 수 있다.)
11. `https://<서비스이름>.onrender.com/` → 로그인 화면 → 8번 아이디와 5번 비밀번호(해시 말고 원래 비밀번호)로 로그인.
12. *새 노트* → 제목·본문 입력 → *저장* → 목록에 보이면 DB 저장 성공.
13. 저장하면 **AI 요약이 자동으로 만들어진다** → 그 노트 화면에서 잠시(수 초~수십 초) 뒤 요약 세 줄이 보이면 Gemini 연결 성공. 실패 문구가 보이면 [§5 배포 직후 확인](#5-배포-직후-확인)의 Gemini 항목대로 로그를 보고 알린다.
14. 끝나면 개발 담당에게 "데모 확인 완료"와 서비스 주소만 알린다(값·키·로그 원문은 보내지 않는다).

---

## 1. 구성 한눈에

```
브라우저 ──https──> Cloudflare(Render 앞단) ──> Render 무료 웹 서비스(Docker, 싱가포르)
                                                   │  Spring Boot jar + 프론트 정적 파일(한 컨테이너)
                                                   ├──> Neon Postgres(싱가포르, sslmode=require)
                                                   └──> Gemini API(x-goog-api-key 헤더)
```

- 이미지는 **Render가 레포의 `Dockerfile`로 직접 빌드**한다. GHCR 이미지를 쓰지 않으므로 GHCR 공개 전환이나 레지스트리 자격 증명이 필요 없다.
- `render.yaml`(Blueprint)도 레포에 있다. 하지만 아래 이유로 **대시보드에서 직접 만들기(§0 ②)가 주 경로**, Blueprint는 보조다.
  - Render 문서상 Blueprint에 `plan: free`를 쓸 수 있고 결제 정보가 필요하다는 문구는 없지만, Blueprint 생성 흐름에서 카드를 묻지 않는다고 문서가 **명시하지는 않는다**.
  - `sync: false` 비밀 값은 Blueprint가 서비스를 **처음 만들 때만** 입력받는다. 이후 추가·변경은 어차피 서비스의 *Environment* 화면에서 한다.
  - Blueprint로 하려면: Render → *+ New* → *Blueprint* → 레포 선택 → `render.yaml` 확인 → 비밀 값 6개 입력 → *Apply*. 카드 입력이 나오면 멈추고 §0 ②로 간다.

## 2. 무료 등급에서 알아 둘 것

### Render 무료 웹 서비스
- 사양 0.1 CPU / 512MB. 파일 시스템은 휘발성(재시작하면 사라짐). 데이터는 전부 Neon에 있으므로 괜찮다.
- **15분 동안 요청이 없으면 잠든다.** 다음 요청이 오면 깨우는데, Render는 "약 1분"이라고 하지만 이 앱(Spring Boot)은 CPU가 0.1이라 **기동까지 수 분** 걸릴 수 있다(로컬에서 `--cpus=0.1 --memory=512m`로 재 보니 기동 약 3분, §7). 그동안 브라우저에는 Render의 대기 화면이 뜬다. 데모 전에는 미리 한 번 열어 깨워 둔다.
- 잠들었다 깨면 앱이 새로 뜨므로 **메모리에 있는 로그인 시도 제한 카운터가 초기화**된다(그래서 비밀번호를 길게, [로그인 계정](#로그인-계정)). 로그인 세션은 DB(Spring Session JDBC)에 있어 유지된다.
- **월 750 무료 인스턴스 시간**(워크스페이스 전체 합). 깨어 있는 시간만 센다. 다 쓰면 그달 말까지 **모든 무료 웹 서비스가 정지**되고 다음 달 1일에 750시간으로 초기화된다(이월 없음). 서비스 하나를 24시간 켜 둬도 한 달 약 720~744시간이라, 이 서비스 하나만 쓰면 보통 넘지 않는다.
- 무료 대역폭을 넘기면, 결제 수단이 없을 때 Render는 그달 남은 기간 무료 서비스를 정지한다. 개인 노트 앱 사용량으로는 거의 해당 없음.
- Render는 무료 서비스를 아무 때나 재시작할 수 있다.

### Neon 무료
- 프로젝트당 **스토리지 1GB**, 컴퓨트 **월 100 CU-시간**(2026-11 갱신된 Neon FAQ 기준. 예전 문서의 0.5GB·191시간 숫자는 옛 값).
- **5분 동안 쿼리가 없으면 컴퓨트가 자동 일시정지**(무료는 끌 수 없음). 다음 연결 때 깨우느라 첫 쿼리가 수백 ms~몇 초 늦다. 앱은 연결 대기 30초(`SPRING_DATASOURCE_HIKARI_CONNECTION_TIMEOUT` 기본 30000)로 이를 견딘다.
- 일시정지 중에는 CU-시간을 쓰지 않는다. Render 헬스 체크는 DB를 건드리지 않게 해서(§4) Neon이 쉴 수 있다. 단, 앱의 AI 작업 워커가 1초마다 DB를 보므로 **앱이 깨어 있는 동안은 Neon도 깨어 있다.** 앱이 잠들면(15분 무요청) Neon도 5분 뒤 쉰다.

## 3. 환경변수 표

이름은 `docs/ARCHITECTURE.md` §8, 그리고 실제로 읽는 곳(`backend/src/main/resources/application.yml`)과 같다. "예시 형식"은 모양만 보여 주는 것이며 실제 값이 아니다.

| 이름 | 필수 | 비밀 | 예시 형식 / 기본값 | 어디서 얻나 |
|---|---|---|---|---|
| `SPRING_DATASOURCE_URL` | 필수 | **비밀** | `jdbc:postgresql://ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require` | Neon *Connect*(풀링 끔)에서 호스트·DB 이름 |
| `SPRING_DATASOURCE_USERNAME` | 필수 | 비밀 | `neondb_owner` | Neon *Connect* |
| `SPRING_DATASOURCE_PASSWORD` | 필수 | **비밀** | `npg_...` | Neon *Connect* |
| `APP_OWNER_USERNAME` | 필수 | 아니오(그래도 공개하지 않음) | 영문 아이디 | 오너가 정함 |
| `APP_OWNER_PASSWORD_HASH` | 필수 | **비밀** | `$2y$10$` + 53자 | [로그인 계정](#로그인-계정)의 `htpasswd` |
| `APP_COOKIE_SECURE` | 운영 필수 | 아니오 | `true` | 고정값. 로컬만 `false` |
| `AI_PROVIDER` | 운영 필수 | 아니오 | `gemini` (기본 `fake`) | 고정값. 넣지 않으면 고정 응답(fake)으로 돈다 |
| `GEMINI_API_KEY` | `AI_PROVIDER=gemini`이면 필수 | **비밀** | `AIza...` | Google AI Studio *Get API key*(결제 설정 없이) |
| `GEMINI_SUMMARY_MODEL` | 선택 | 아니오 | 기본 `gemini-3.5-flash-lite` | AI.md / Iris |
| `GEMINI_QUIZ_MODEL` | 선택 | 아니오 | 기본 `gemini-3.6-flash` | AI.md / Iris |
| `GEMINI_QUIZ_FALLBACK_MODEL` | 선택 | 아니오 | 기본 빈 값(끔). **넣지 않는 것**이 끔 | Iris 결정 후 |
| `AI_DAILY_LIMIT` | 선택 | 아니오 | 기본 `20` | ARCH §8 |
| `AI_DAILY_REGEN_LIMIT` | 선택 | 아니오 | 기본 `5` | ARCH §8 |
| `AI_MIN_INTERVAL_MS` | 선택 | 아니오 | 기본 `4000` | ARCH §8 |
| `AI_TIMEOUT_MS` | 선택 | 아니오 | 기본 `25000` | ARCH §8 |
| `NOTE_BODY_MAX` | 선택 | 아니오 | 기본 `20000` | ARCH §8 |
| `SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE` | 선택 | 아니오 | 기본 `4` | ARCH §8 |
| `SPRING_DATASOURCE_HIKARI_CONNECTION_TIMEOUT` | 선택 | 아니오 | 기본 `30000` | ARCH §8 |
| `JAVA_TOOL_OPTIONS` | 넣지 않음 | 아니오 | Dockerfile에 있음(`-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -Xss512k -XX:TieredStopAtLevel=1`) | 바꿀 일 없음 |
| `PORT` | **넣지 않음** | 아니오 | Render가 자동으로 넣음(기본 10000). 앱의 `server.port`가 따른다. 로컬 기본 8080 | Render |

> ⚠️ **숫자 변수를 빈 문자열로 두면 앱이 뜨지 않는다**(PR #29). `AI_DAILY_LIMIT=` 처럼 이름만 넣고 값을 비우면 `""`를 숫자로 못 바꿔 기동 실패한다. 기본값을 쓰려면 **변수 자체를 넣지 않는다**(`GEMINI_QUIZ_FALLBACK_MODEL`도 같은 방식으로 "끔").

### 비밀 값 다루기
- 비밀(`SPRING_DATASOURCE_URL`·`_PASSWORD`, `APP_OWNER_PASSWORD_HASH`, `GEMINI_API_KEY`, 그리고 세션 쿠키 값)은 **오너가 Render 서비스의 *Environment* 화면에 직접** 넣는다.
- 레포(커밋·`.env.example`·`render.yaml`), 채팅, 이슈, PR, 스크린샷, 로그 붙여넣기 **어디에도 두지 않는다.** 실수로 올렸다면 지우는 것만으로는 부족하다 → 즉시 값을 바꾼다(Neon *Roles* → *Reset password*, AI Studio에서 키 삭제 후 새로 발급, 새 비밀번호 해시).
- 로컬 개발용 `.env`는 `.gitignore`가 막는다(`.env`, `.env.*`, 단 `.env.example`만 허용). Docker 빌드에도 안 들어간다(`.dockerignore`).
- 앱 로그에 비밀이 찍히지 않는지 코드로 확인한 결과(2026-12, #19):
  - Gemini 키: `x-goog-api-key` 헤더로만 보내고 URL에 넣지 않는다. 요청·응답 로깅 인터셉터 없음. 오류 로그는 모델 이름·HTTP 상태·오류 이름(`RESOURCE_EXHAUSTED` 등)만. `GeminiProperties.toString()`은 키를 `***`로 가린다.
  - 비밀번호 해시: `AuthProperties.Owner.toString()`은 `***`. **형식 검사를 고쳤다**: 전에는 해시 칸에 평문 비밀번호를 잘못 넣으면 기동 실패 메시지에 그 값이 그대로 찍혔다(Spring Boot 바인딩 오류는 거부된 값을 출력). 이제 값 없이 "BCrypt 해시여야 합니다"만 나온다(`AuthPropertiesTest`).
  - DB 비밀번호: 앱이 출력하지 않는다(Hikari·Flyway는 URL·비밀번호를 로그에 남기지 않음). URL에 비밀번호를 넣지 말고 `_PASSWORD`로 따로 넣는다.
  - 서버 오류 로그는 예외 클래스·위치만(메시지·본문 없음). 노트 본문·프롬프트·AI 응답 본문은 로그에 남기지 않는다.

## 4. 헬스 체크

| 경로 | 인증 | DB 확인 | 쓰는 곳 |
|---|---|---|---|
| `/actuator/health/liveness` | 없음 | **안 함** | Render Health Check Path |
| `/actuator/health` | 없음 | 함(`{"status":"UP"}`이면 DB 연결도 정상) | 사람이 배포 직후 확인 |

- Render 헬스 체크는 5초 안에 2xx/3xx를 받아야 하고, 실행 중 60초 연속 실패하면 인스턴스를 재시작한다. DB 확인을 넣으면 Neon이 일시정지에서 깨는 몇 초 동안 실패로 보여 **불필요한 재시작**이 날 수 있고, 헬스 체크가 Neon을 계속 깨워 컴퓨트 시간을 쓴다. 그래서 Render용은 DB를 보지 않는 liveness로 했다. 앱 기동 과정(Flyway 마이그레이션)에서 이미 DB에 붙으므로, DB 주소가 틀리면 앱이 아예 뜨지 않아 배포 실패로 드러난다.
- 응답에는 상태와 그룹 이름만 나오고 상세(DB 종류 등)는 나오지 않는다. 다른 actuator 엔드포인트는 열지 않는다.

## 5. 배포 직후 확인

체크리스트(배포할 때마다, 특히 첫 배포):

- [ ] Render 서비스 상태 **Live**, *Logs*에 `Started StudyNoteApplicationKt` 와 `Tomcat started on port 10000`(또는 Render가 준 PORT).
- [ ] `/actuator/health` → `{"status":"UP",...}` (DB 연결).
- [ ] `/` → 로그인 화면. 로그인 성공. 틀린 비밀번호로 한 번 → "남은 시도" 안내.
- [ ] 노트 하나 저장 → 새로고침 후에도 보임.
- [ ] 저장한 노트에 AI 요약(세 줄)이 자동으로 생김.
- [ ] **Gemini 응답 필드 확인(첫 배포 1회)** — 아래.
- [ ] **클라이언트 IP 확인(첫 배포 1회)** — §6.
- [ ] 브라우저 개발자 도구 → *Application* → *Cookies*: `SESSION`·`XSRF-TOKEN`에 **Secure** 표시(= `APP_COOKIE_SECURE=true` 적용).

### Gemini 실제 호출 1회로 응답 필드명 확인
앱은 Gemini 응답에서 `candidates[0].content.parts[].text`를 읽어 JSON으로 해석한다(`GeminiAiClient`). 테스트는 WireMock 가짜 응답으로만 돌았으므로, 실제 응답 모양이 같은지 첫 배포에서 한 번 본다.

1. 짧은 노트를 하나 저장한다(저장하면 요약 생성이 자동으로 한 번 호출된다).
2. Render 서비스 → *Logs*에서 `ai call` 로 검색한다.
   - `ai call model=gemini-3.5-flash-lite retry=false result=OK` → **필드명 일치.** 끝.
   - `result=INVALID_OUTPUT` 이고 바로 위에 `gemini invalid output: model=... detail=EMPTY:...` / `OUTPUT_NOT_JSON` / `SCHEMA_MISMATCH` / `RESPONSE_NOT_JSON` → **필드명·형식 어긋남.**
   - `result=CONFIG_ERROR`, 위에 `gemini error: model=... status=400|403|404 error=...` → 키·모델 이름 문제(`404 NOT_FOUND`면 모델 이름, `403 PERMISSION_DENIED`면 키).
   - `result=RATE_LIMITED_429`(`error=RESOURCE_EXHAUSTED`) → 무료 한도. 다음 날 다시.
3. 어긋나면: 그 **로그 한 줄만**(이 로그에는 키·본문이 없다) 이슈에 붙여 **Iris(AI 담당)** 를 멘션하고, 개발 담당(Max)에게도 알린다. 로그 전체나 화면 캡처에 다른 값이 섞이지 않게 한 줄만 복사한다.
4. 무료 등급 입력이 Google 서비스 개선에 쓰일 수 있다는 안내는 [AI.md](AI.md). 확인용 노트에는 민감한 내용을 넣지 않는다.

## 6. 프록시 뒤 클라이언트 IP (로그인 시도 제한)

로그인 시도 제한(IP별 5회, 계정 전체 1시간 20회, ARCH §5)은 `ClientIpResolver`가 고른 IP를 키로 쓴다.

- Render 앞단에는 Cloudflare가 있고, 요청은 `Cloudflare → Render 내부 프록시 → 앱` 순서로 온다. 이때 `X-Forwarded-For`는 **클라이언트가 보낸 값을 지우지 않고 뒤에 덧붙여** `<위조 가능 값>, <실제 IP>, <Cloudflare IP>, <10.x Render 내부 IP>` 모양이 된다(Render 커뮤니티·Render 직원 시연 레포 `johnbeynon/header-test` 관찰 기준, Render 공식 문서에는 이 헤더 설명이 없음).
- 원래 코드는 `X-Forwarded-For`의 **맨 오른쪽 값**을 썼다. Render에서는 그 값이 Render 내부 주소(10.x)라 **모든 사람이 같은 IP로 묶여**, 공격자가 5번 틀리면 오너도 15분 막히는 문제가 있었다. → **고쳤다(#19)**.
- 지금 규칙:
  1. `CF-Connecting-IP`가 IPv4/IPv6 모양이면 그 값(IP 한 개). 호스트명이나 쉼표·포트·대괄호가 섞인 값이면 무시하고 2번으로. Cloudflare가 실제 접속 IP로 채우고, 클라이언트가 이 헤더를 직접 넣으면 Cloudflare가 403(error 1000)으로 막아 앱까지 오지 않는다.
  2. 없으면 `X-Forwarded-For` 맨 오른쪽 값(신뢰 프록시 1단 구성용, 로컬·다른 호스팅).
  3. 그것도 없으면 연결 주소(remoteAddr).
- 어느 출처든 고른 IP는 소문자로 맞춘다(IPv6 대소문자 차이로 키가 갈리지 않게, #54). `::` 등 압축 형식은 정규화하지 않는다.
- 이 규칙은 "앱에 오는 요청은 모두 Cloudflare를 거친다"(Render의 `onrender.com` 구성)를 전제로 한다. 다른 호스팅으로 옮기면 다시 확인한다.

확인 방법(첫 배포 1회, 체크리스트 항목):
1. 휴대폰 데이터(와이파이 끔)로 사이트를 열고 **틀린 비밀번호로 2번** 로그인 → "아이디 또는 비밀번호가 맞지 않아요 (남은 시도 3회)".
2. 같은 때 PC(다른 네트워크, 집 와이파이)에서 **틀린 비밀번호로 1번** → **"남은 시도 4회"** 가 나오면 IP별로 나뉘는 것(정상). "남은 시도 2회"면 모두가 한 IP로 묶인 것 → 개발 담당에게 알린다.
3. 끝나면 올바른 비밀번호로 로그인해 둔다(제한은 15분 뒤 또는 재시작 시 풀림).

## 7. 로컬에서 운영과 비슷하게 돌려 보기

```bash
# DB
docker network create sn-net
docker run -d --name sn-db --network sn-net -e POSTGRES_DB=studynote -e POSTGRES_USER=studynote -e POSTGRES_PASSWORD=<임의값> postgres:16-alpine
# 앱(Render 무료 사양 흉내: 512MB, CPU 0.1, PORT 10000)
docker build -t study-note:local .
docker run --rm --name sn-app --network sn-net --memory=512m --cpus=0.1 -p 10000:10000 \
  -e PORT=10000 -e SPRING_DATASOURCE_URL=jdbc:postgresql://sn-db:5432/studynote \
  -e SPRING_DATASOURCE_USERNAME=studynote -e SPRING_DATASOURCE_PASSWORD=<임의값> \
  -e APP_OWNER_USERNAME=owner -e APP_OWNER_PASSWORD_HASH='<htpasswd 해시>' \
  -e APP_COOKIE_SECURE=false -e AI_PROVIDER=fake study-note:local
curl localhost:10000/actuator/health/liveness
```

`--cpus=0.1`이면 기동이 수 분 걸린다(Render 무료에서 잠들었다 깰 때와 비슷). 빨리 보려면 `--cpus` 를 빼고 돌린다.

## 8. 되돌리기

- **이전 배포로 롤백**: Render 서비스 → *Events*(또는 *Deploys*) → 되돌릴 성공 배포 옆 *Rollback* → *Rollback to this deploy*. 무료는 **최근 두 개의 이전 배포**까지만 된다.
  - 대시보드에서 롤백하면 **자동 배포가 꺼진다.** 고친 뒤 *Settings* → *Auto-Deploy*를 다시 켠다.
  - 롤백은 코드만 되돌린다. DB 마이그레이션(Flyway)은 되돌리지 않는다. 새 마이그레이션이 들어간 배포를 롤백하기 전에는 개발 담당과 상의한다.
- **더 오래된 버전**: GitHub에서 문제 커밋을 `git revert` 하는 PR을 만들어 main에 머지 → 자동 배포.
- **환경변수 되돌리기**: 서비스 → *Environment* → 값 수정 → *Save Changes* → 저장 옵션 중 배포까지 하는 것을 고른다(값은 재시작해야 적용). Render 화면은 변수의 이전 값을 보여 주지 않으므로, 바꾸기 전 값은 오너의 비밀번호 관리자에 둔다.
- **AI만 끄기**: `AI_PROVIDER`를 `fake`로 바꾸고 저장 → 고정 응답으로 돈다(Gemini 호출 없음).

## 9. 한도에 걸리면

| 무엇 | 걸리면 멈추는 것 | 언제 풀리나 | 할 일 |
|---|---|---|---|
| Render 월 750 무료 시간 | 무료 웹 서비스 전체 정지(사이트 접속 불가) | 다음 달 1일 | 기다린다. 유료 전환 금지 |
| Render 무료 대역폭 | (결제 수단 없음) 그달 남은 기간 무료 서비스 정지 | 다음 달 1일 | 기다린다 |
| Neon 컴퓨트 월 100 CU-시간 | DB 컴퓨트 정지 → 앱의 DB 요청 실패(로그인·노트 모두 오류, `/actuator/health` DOWN) | 다음 달(Neon 결제 주기 시작) | 기다린다. Neon *Usage* 화면에서 사용량 확인 |
| Neon 스토리지 1GB | 새 데이터 쓰기가 막힐 수 있음(읽기는 됨) | 데이터를 지워 줄이면 | 오래된 노트 정리. 텍스트 노트만이라 현실적으로 멀다 |
| Gemini 무료 하루 한도(RPD) | AI 요약·퀴즈 생성만 막힘(429, 화면에 안내). 노트는 정상 | 다음 날(태평양 시간 자정) | 기다린다. `AI_DAILY_LIMIT`가 그 전에 앱에서 먼저 막는다 |

---

## 로그인 계정

- 계정은 `APP_OWNER_USERNAME`과 `APP_OWNER_PASSWORD_HASH`(BCrypt 해시) 두 환경변수로만 정한다. DB에 사용자 테이블은 없다.
- **비밀번호는 16자 이상 무작위로 만든다.** 로그인 시도 제한 카운터는 메모리에 있어 서버가 재시작(Render 무료는 잠들었다 깨면 재시작)될 때마다 초기화되므로, 제한만으로는 추측 공격을 충분히 막지 못한다. 비밀번호 관리자로 생성해 보관한다.
- 해시 만들기(비밀번호를 명령줄 인자로 넘기지 않아 셸 기록에 남지 않음):

  ```bash
  htpasswd -nBC 10 '' | tr -d ':\n'; echo
  # 비밀번호를 두 번 입력하면 $2y$10$... 로 시작하는 해시가 나온다. 이 값을 APP_OWNER_PASSWORD_HASH에 넣는다.
  ```

  `htpasswd`가 없으면 macOS는 기본 포함, Linux는 `apache2-utils`(Debian/Ubuntu) 패키지. Spring Security의 BCrypt는 `$2a`/`$2b`/`$2y`를 모두 받는다.
- 비밀번호를 바꾸려면 새 해시를 만들어 Render 환경변수를 바꾸고 재배포한다.
- 해시 칸에 평문을 넣으면 앱이 "BCrypt 해시여야 합니다"로 뜨지 않는다(값은 로그에 나오지 않음). 해시를 다시 만들어 넣는다.

## AI

`AI_PROVIDER`는 로컬·CI 기본 `fake`, 운영만 `gemini`. 무료 등급 안내는 [AI.md](AI.md).
