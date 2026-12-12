## HTTP 상태 코드 자주 쓰는 것만

첫 자리로 종류가 나뉜다.
- 1xx 정보, 2xx 성공, 3xx 리다이렉션, 4xx 클라이언트 오류, 5xx 서버 오류

### 2xx
- 200 OK: 일반적인 성공
- 201 Created: 새 리소스 생성 성공. 보통 `Location` 헤더에 새 리소스 주소를 담는다.
- 204 No Content: 성공했는데 응답 본문이 없음. 삭제 API에서 자주 씀.

### 3xx
- 301 Moved Permanently: 영구 이동
- 302 Found: 임시 이동
- 304 Not Modified: 캐시된 걸 그대로 써도 됨

### 4xx
- 400 Bad Request: 요청 형식이 잘못됨(검증 실패 등)
- 401 Unauthorized: 이름은 Unauthorized인데 실제 의미는 **인증 안 됨**(로그인 필요)
- 403 Forbidden: 누군지는 아는데 **권한이 없음**
- 404 Not Found: 리소스 없음
- 409 Conflict: 현재 상태와 충돌(중복 가입 등)

### 5xx
- 500 Internal Server Error: 서버 내부 오류
- 503 Service Unavailable: 과부하·점검으로 잠깐 처리 불가

401이랑 403 구분이 시험에 잘 나옴!
