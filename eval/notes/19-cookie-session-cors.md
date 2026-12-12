## 쿠키, 세션, CORS 한 번에 정리

프론트(Vite 개발 서버)에서 백엔드 API 부르는데 로그인이 유지가 안 돼서 공부한 내용.

---

## 1. 쿠키

HTTP는 **무상태(stateless)** 라서 서버는 요청끼리 누가 보낸 건지 모른다. 그래서 브라우저가 작은 값을 저장해 뒀다가 요청마다 자동으로 보내게 하는 게 쿠키.

### 흐름
1. 서버 응답 헤더: `Set-Cookie: SESSION=abc123; Path=/; HttpOnly; Secure; SameSite=Lax`
2. 브라우저가 저장
3. 이후 같은 사이트 요청마다 요청 헤더: `Cookie: SESSION=abc123`

### 쿠키 속성

| 속성 | 의미 |
|---|---|
| `Expires` / `Max-Age` | 만료 시각 / 남은 초. 둘 다 있으면 `Max-Age`가 우선. 둘 다 없으면 **세션 쿠키**라서 브라우저를 닫으면 사라짐 |
| `Domain` | 쿠키를 보낼 도메인. 지정하면 하위 도메인까지 포함, 안 쓰면 쿠키를 만든 호스트에만 |
| `Path` | 이 경로와 그 하위 경로 요청에만 보냄 |
| `Secure` | HTTPS 요청에만 보냄 |
| `HttpOnly` | 자바스크립트(`document.cookie`)로 못 읽음 → XSS로 쿠키 훔치는 걸 막음 |
| `SameSite` | 다른 사이트에서 시작된 요청에 쿠키를 보낼지 |

### SameSite 값
- `Strict`: 다른 사이트에서 시작된 요청에는 **절대** 안 보냄. 외부 링크로 들어와도 처음엔 로그인이 안 된 것처럼 보일 수 있음.
- `Lax`: 다른 사이트에서 오는 요청 중 **최상위 이동(링크 클릭)의 GET**에는 보내고, 이미지·iframe·fetch 같은 하위 요청이나 POST에는 안 보냄. 크롬은 SameSite를 안 쓰면 **Lax로 취급**한다(브라우저마다 기본값이 다를 수 있음).
- `None`: 다 보냄. 대신 **반드시 `Secure`가 같이 있어야** 한다. 없으면 브라우저가 쿠키를 거부.
- SameSite는 CSRF(사용자 몰래 다른 사이트에서 요청 보내기)를 막는 데 도움이 된다.

## 2. 세션

- 쿠키에 사용자 정보를 직접 넣으면 위변조 위험 → 서버에 정보를 저장하고, 브라우저에는 **세션 ID**만 쿠키로 준다.
- 서버는 요청의 세션 ID로 저장소에서 사용자 정보를 찾는다.
- 톰캣(스프링 부트 기본 서버)의 기본 세션 쿠키 이름은 `JSESSIONID`. 스프링 세션(Spring Session)을 쓰면 기본 이름이 `SESSION`.
- 스프링 부트 기본 세션 만료 시간은 30분(`server.servlet.session.timeout`). 마지막 요청 이후 이 시간 동안 요청이 없으면 만료.
- 서버가 여러 대면 세션 저장소를 공유해야 함(DB, Redis 등). 아니면 다른 서버로 간 요청은 로그인이 풀린 것처럼 보인다.

### 세션 vs 토큰(JWT) 간단 비교
| | 세션 | JWT |
|---|---|---|
| 상태 저장 | 서버가 저장 | 토큰 자체에 정보(서버 저장 없음) |
| 강제 로그아웃 | 서버에서 세션 삭제하면 끝 | 만료 전엔 어렵다(블랙리스트 등 필요) |
| 확장 | 저장소 공유 필요 | 서버 늘리기 쉬움 |

---

## 3. CORS

### 출처(Origin)
- 출처 = **스킴 + 호스트 + 포트**. 셋 중 하나라도 다르면 다른 출처.
- `http://localhost:5173` 과 `http://localhost:8080` → 포트가 달라서 **다른 출처**.
- 브라우저는 기본적으로 **동일 출처 정책(SOP)** 으로 다른 출처 응답을 자바스크립트가 읽지 못하게 막는다.
- CORS는 서버가 "이 출처는 읽어도 돼"라고 응답 헤더로 **허락**해 주는 방법.

### 중요한 오해
- CORS는 **브라우저**가 검사하는 것. 서버끼리 호출하거나 curl, Postman으로 부르면 CORS 오류가 없다.
- 단순 요청은 서버까지 가서 처리되고, 브라우저가 응답을 자바스크립트에 안 넘겨줄 뿐이다. (그래서 CORS가 CSRF 방어 수단은 아님)

### 단순 요청 vs 사전 요청(preflight)
단순 요청 조건(모두 만족해야 함)
- 메서드: `GET`, `HEAD`, `POST` 중 하나
- 직접 넣는 헤더가 `Accept`, `Accept-Language`, `Content-Language`, `Content-Type` 같은 허용된 것뿐
- `Content-Type`이 `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain` 중 하나

이 조건을 벗어나면 브라우저가 진짜 요청 전에 **`OPTIONS` 메서드로 사전 요청**을 보낸다.
- 예: `Content-Type: application/json`으로 POST → preflight 발생!
- 예: `PUT`, `DELETE`, `PATCH` → preflight 발생
- 예: `Authorization` 헤더나 `X-XSRF-TOKEN` 같은 커스텀 헤더 → preflight 발생

### 주요 응답 헤더
| 헤더 | 의미 |
|---|---|
| `Access-Control-Allow-Origin` | 허용할 출처. `*`이면 모두 |
| `Access-Control-Allow-Methods` | (preflight) 허용 메서드 |
| `Access-Control-Allow-Headers` | (preflight) 허용 요청 헤더 |
| `Access-Control-Allow-Credentials` | `true`면 쿠키 포함 요청 응답을 읽게 허용 |
| `Access-Control-Max-Age` | preflight 결과를 캐시할 초 |

### 쿠키를 같이 보내려면 (내가 막혔던 부분)
- 프론트: `fetch(url, { credentials: "include" })` (axios는 `withCredentials: true`)
- 서버: `Access-Control-Allow-Credentials: true`
- 그리고 **`Access-Control-Allow-Origin`에 `*`를 쓰면 안 된다.** 정확한 출처(`http://localhost:5173`)를 적어야 한다.

### 스프링 설정 예
```kotlin
@Configuration
class WebConfig : WebMvcConfigurer {
    override fun addCorsMappings(registry: CorsRegistry) {
        registry.addMapping("/api/**")
            .allowedOrigins("http://localhost:5173")
            .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE")
            .allowCredentials(true)
            .maxAge(3600)
    }
}
```
- 스프링 시큐리티를 쓰면 시큐리티 필터가 먼저 요청을 받으니까 `http.cors { }`도 켜 줘야 preflight가 인증에 막히지 않는다.

### 다른 해결법: 같은 출처로 만들기
- 개발할 때 Vite의 `server.proxy`로 `/api` 요청을 백엔드로 넘기면 브라우저 입장에선 같은 출처라서 CORS 자체가 필요 없다.
- 배포할 때도 프론트 정적 파일을 백엔드가 같이 서빙하면 같은 출처.
