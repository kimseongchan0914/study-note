## PostgreSQL 인덱스 기초

인덱스 = 책 뒤의 찾아보기. 원하는 행을 테이블 전체를 안 뒤지고 빨리 찾게 해 준다.

### 기본 문법
```sql
CREATE INDEX idx_note_user_id ON note (user_id);
```
- 인덱스 종류를 안 쓰면 **B-tree**로 만들어진다(기본값).
- `PRIMARY KEY`, `UNIQUE` 제약을 걸면 PostgreSQL이 자동으로 유니크 B-tree 인덱스를 만든다.
- 외래 키(`REFERENCES`)는 인덱스를 자동으로 안 만든다! 참조하는 쪽 컬럼에 인덱스가 필요하면 직접 만들어야 함.

### 인덱스 종류
- B-tree: `=`, `<`, `>`, `BETWEEN`, 정렬(`ORDER BY`)에 쓸 수 있음. 제일 많이 씀.
- Hash: `=` 비교만.
- GIN: 배열, `jsonb`, 전문 검색처럼 값 하나에 여러 요소가 들어 있는 경우.
- GiST: 위치 데이터 같은 기하 타입, 범위 타입.
- BRIN: 아주 큰 테이블에서 값이 물리적 순서와 비슷하게 쌓일 때(예: 생성 시각). 크기가 매우 작다.

### 복합 인덱스
```sql
CREATE INDEX idx_note_user_created ON note (user_id, created_at);
```
- 컬럼 순서가 중요하다. 앞쪽 컬럼(`user_id`)으로 조건을 걸 때 가장 효율적이다.
- `WHERE user_id = 1 ORDER BY created_at DESC` 같은 쿼리에 잘 맞음.
- `created_at`만으로 조건을 걸면 이 인덱스는 효율이 많이 떨어진다.

### 인덱스를 못 타는 흔한 경우
- `LIKE '%검색어'`처럼 앞에 `%`가 붙은 패턴 → B-tree 못 씀.
- 컬럼에 함수를 씌운 조건: `WHERE lower(email) = 'a@b.c'` → 일반 인덱스 못 씀. 이때는 식 인덱스 `CREATE INDEX ON users (lower(email));`를 만든다.
- 테이블이 작거나 조건에 맞는 행이 너무 많으면 플래너가 그냥 순차 스캔이 낫다고 판단할 수 있다(이건 오류가 아님).

### 단점
- 인덱스도 디스크 공간을 쓴다.
- INSERT/UPDATE/DELETE 할 때 인덱스도 같이 고쳐야 해서 쓰기가 느려진다.
- 그래서 아무 데나 만들지 말고 자주 조회하는 조건에만.

### 운영 중인 테이블에 만들 때
- 그냥 `CREATE INDEX`는 만드는 동안 그 테이블에 쓰기(INSERT/UPDATE/DELETE)를 막는다.
- `CREATE INDEX CONCURRENTLY`는 쓰기를 막지 않는 대신 더 오래 걸리고, **트랜잭션 블록 안에서 실행할 수 없다.**
