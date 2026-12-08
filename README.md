# study-note

공부 노트 서비스. (기능 범위: [docs/PRD.md](docs/PRD.md))

## 스택

- 프론트: React + Vite + TypeScript + Tailwind (`frontend/`)
- 백엔드: Spring Boot 3 + Kotlin + JPA + PostgreSQL (`backend/`), 프론트 빌드를 함께 서빙
- AI: Gemini API 무료 등급 (하루 상한 기본 20회, 최대 50회)
- 배포: Render 무료 + Neon 무료 Postgres

## 개발

```bash
cp .env.example .env   # 값을 채운다. .env는 커밋하지 않는다.
```

### 백엔드 (`backend/`, JDK 21 — Gradle 툴체인이 없으면 내려받음)

```bash
cd backend
./gradlew test                      # Docker 필요(Testcontainers PostgreSQL)
./gradlew build -PskipFrontend      # 프론트 빌드 없이. ../frontend 가 없으면 자동으로 건너뜀
# 로컬 실행: 로컬 Postgres(application-local.yml 주석 참고) 후
./gradlew bootRun --args='--spring.profiles.active=local'
```

## 규칙

- `main`에 직접 푸시하지 않는다. 모든 변경은 PR로, CI 통과 후 머지.
- API 키·비밀번호는 환경변수로만 다룬다. 레포에 절대 넣지 않는다.
- 비용 지출 0원: 유료 플랜·결제 수단을 등록하지 않는다.

## 문서

- [PRD](docs/PRD.md) · [배포](docs/DEPLOY.md) · [AI 사용 안내](docs/AI.md)
