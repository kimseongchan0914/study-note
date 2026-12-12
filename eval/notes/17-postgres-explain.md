## PostgreSQL EXPLAIN으로 쿼리 계획 읽기

쿼리가 느릴 때 "인덱스 탔나?"를 감으로 말하지 말고 EXPLAIN으로 확인하기.

### EXPLAIN vs EXPLAIN ANALYZE

| 명령 | 쿼리 실행 여부 | 보여 주는 것 |
|---|---|---|
| `EXPLAIN` | 실행 안 함 | 플래너가 **예상한** 계획과 비용 |
| `EXPLAIN ANALYZE` | **실제로 실행함** | 예상 + 실제 시간, 실제 행 수, 반복 횟수 |
| `EXPLAIN (ANALYZE, BUFFERS)` | 실제로 실행함 | 위 + 버퍼(공유 메모리·디스크) 읽기 수 |

**주의**: `EXPLAIN ANALYZE`는 진짜로 실행하니까 `UPDATE`/`DELETE`/`INSERT`에 쓰면 데이터가 바뀐다. 이렇게 감싸서 쓰기:
```sql
BEGIN;
EXPLAIN ANALYZE UPDATE note SET title = 'x' WHERE id = 1;
ROLLBACK;
```

### 예시 테이블
```sql
CREATE TABLE note (
    id         bigserial PRIMARY KEY,
    user_id    bigint      NOT NULL,
    title      text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
-- 10만 행 넣었다고 치고
```

### 1) 인덱스 없을 때
```sql
EXPLAIN SELECT * FROM note WHERE user_id = 42;
```
```
Seq Scan on note  (cost=0.00..1887.00 rows=10 width=52)
  Filter: (user_id = 42)
```
읽는 법
- `Seq Scan`: 테이블을 처음부터 끝까지 다 읽는 순차 스캔.
- `cost=0.00..1887.00`: 앞 숫자는 **첫 행을 내놓기까지** 드는 예상 비용(시작 비용), 뒤 숫자는 **모든 행을 내놓기까지** 드는 예상 총 비용. 단위는 ms가 아니라 플래너 내부 단위(디스크 페이지 하나 순차로 읽는 비용 = 1.0 기준).
- `rows=10`: 이 노드가 내놓을 거라고 **예상한** 행 수.
- `width=52`: 행 하나의 평균 예상 크기(바이트).
- `Filter`: 읽은 행에 조건을 걸러 낸 것. 읽고 나서 버린다는 뜻이라 버리는 행이 많으면 비효율.

### 2) 인덱스 만든 뒤
```sql
CREATE INDEX idx_note_user_id ON note (user_id);
ANALYZE note;
EXPLAIN ANALYZE SELECT * FROM note WHERE user_id = 42;
```
```
Index Scan using idx_note_user_id on note  (cost=0.29..8.47 rows=10 width=52) (actual time=0.021..0.035 rows=12 loops=1)
  Index Cond: (user_id = 42)
Planning Time: 0.110 ms
Execution Time: 0.060 ms
```
- `Index Scan`: 인덱스에서 위치를 찾고 테이블(힙)에서 실제 행을 읽는다.
- `Index Cond`: 인덱스로 처리한 조건. `Filter`랑 다르게 애초에 맞는 것만 찾아간다.
- `actual time=0.021..0.035`: 실제 첫 행까지 / 마지막 행까지 걸린 시간(ms). **루프 1번당** 값이다.
- `rows=12`(actual): 실제 나온 행 수. 예상(rows=10)과 크게 다르면 통계가 오래됐을 수 있다 → `ANALYZE`로 갱신.
- `loops=1`: 이 노드가 실행된 횟수. 조인 안쪽 노드는 여러 번 돌 수 있어서, 총 시간은 대략 `actual time × loops`.
- `Planning Time`은 계획 세우는 시간, `Execution Time`은 실행 시간.

### 스캔 종류 정리

| 노드 | 뜻 | 언제 |
|---|---|---|
| Seq Scan | 테이블 전체 순차 읽기 | 인덱스 없음, 테이블이 작음, 조건에 맞는 행이 많음 |
| Index Scan | 인덱스로 찾고 테이블에서 행 읽기 | 조건에 맞는 행이 적을 때 |
| Index Only Scan | **테이블을 안 읽고** 인덱스만으로 답함 | 필요한 컬럼이 전부 인덱스에 있을 때(+ visibility map이 최신일 때) |
| Bitmap Index Scan + Bitmap Heap Scan | 인덱스로 맞는 위치를 비트맵으로 모은 뒤 테이블 페이지 순서대로 읽음 | 맞는 행이 중간 정도로 많을 때, 여러 인덱스를 AND/OR로 합칠 때 |

Index Only Scan 예:
```sql
EXPLAIN SELECT user_id FROM note WHERE user_id = 42;
-- Index Only Scan using idx_note_user_id on note ...
```
`SELECT *`가 아니라 인덱스에 있는 `user_id`만 달라고 했으니까 테이블을 안 봐도 된다.

### 조인 방식

| 방식 | 동작 | 유리할 때 |
|---|---|---|
| Nested Loop | 바깥 행마다 안쪽을 찾음 | 바깥 행이 적고 안쪽에 인덱스가 있을 때 |
| Hash Join | 한쪽(작은 쪽)으로 해시 테이블을 만들고 다른 쪽을 훑으며 맞춤 | 큰 테이블끼리 `=` 조인 |
| Merge Join | 양쪽을 조인 키로 정렬한 뒤 나란히 훑음 | 둘 다 이미 정렬돼 있을 때(인덱스 등) |

### 왜 인덱스를 안 타지?
- 조건에 맞는 행이 테이블의 큰 비율이면 인덱스로 왔다 갔다 하는 것보다 Seq Scan이 싸다고 플래너가 판단한다. 정상이다.
- 통계가 오래됨 → `ANALYZE 테이블명;` (autovacuum이 자동으로도 함)
- 컬럼에 함수를 씌움(`WHERE date(created_at) = ...`) → 식 인덱스를 만들거나 범위 조건으로 바꾸기:
  ```sql
  WHERE created_at >= '2026-12-01' AND created_at < '2026-12-02'
  ```
- 타입이 안 맞아서 형 변환이 일어남.

### 내가 보는 순서
1. 제일 안쪽(들여쓰기 깊은) 노드부터 읽는다. 실행은 안쪽 → 바깥쪽으로 결과가 올라간다.
2. `actual time × loops`가 큰 노드를 찾는다.
3. 예상 rows와 실제 rows가 10배 이상 차이 나면 통계부터 의심.
4. `Filter`로 버리는 행(`Rows Removed by Filter`)이 많은 Seq Scan이면 인덱스 후보.
