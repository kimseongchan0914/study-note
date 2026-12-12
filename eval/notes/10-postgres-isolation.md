## 트랜잭션 격리 수준 (PostgreSQL 기준)

### ACID 복습
- Atomicity 원자성: 전부 성공하거나 전부 실패
- Consistency 일관성: 제약 조건을 항상 지킴
- Isolation 격리성: 동시에 실행되는 트랜잭션끼리 영향을 덜 받게
- Durability 지속성: 커밋된 건 장애가 나도 남음

격리 수준은 이 중 I를 얼마나 강하게 지킬지 정하는 것.

### 동시성 이상 현상
- Dirty Read: 다른 트랜잭션이 **커밋 안 한** 값을 읽음
- Non-Repeatable Read: 같은 행을 두 번 읽었는데 그 사이 다른 트랜잭션이 수정·커밋해서 값이 다름
- Phantom Read: 같은 조건으로 두 번 조회했는데 그 사이 다른 트랜잭션이 행을 추가·삭제해서 결과 행 집합이 다름

### SQL 표준 4단계
| 격리 수준 | Dirty Read | Non-Repeatable | Phantom |
|---|---|---|---|
| READ UNCOMMITTED | 가능 | 가능 | 가능 |
| READ COMMITTED | 안 됨 | 가능 | 가능 |
| REPEATABLE READ | 안 됨 | 안 됨 | 가능 |
| SERIALIZABLE | 안 됨 | 안 됨 | 안 됨 |

(표준이 "허용한다"는 거고, DB마다 더 강하게 막을 수 있다.)

### PostgreSQL에서 다른 점
- **기본값은 READ COMMITTED.** (MySQL InnoDB 기본값은 REPEATABLE READ라서 다름)
- READ UNCOMMITTED를 지정해도 PostgreSQL은 READ COMMITTED처럼 동작한다. 즉 Dirty Read는 절대 안 생긴다.
- PostgreSQL의 REPEATABLE READ는 트랜잭션 시작 후 첫 쿼리 시점의 스냅샷을 계속 보기 때문에 **Phantom Read도 생기지 않는다.**
- REPEATABLE READ에서 내 스냅샷 이후에 다른 트랜잭션이 수정·커밋한 행을 내가 수정하려 하면 직렬화 실패 오류(`could not serialize access due to concurrent update`)가 난다. 애플리케이션에서 트랜잭션을 처음부터 **재시도**해야 한다.
- SERIALIZABLE도 마찬가지로 충돌이 감지되면 직렬화 실패로 끝나므로 재시도 로직이 필요하다.

### READ COMMITTED 동작
- 쿼리(문장) 하나가 시작할 때마다 새 스냅샷을 본다.
- 그래서 같은 트랜잭션 안에서도 SELECT를 두 번 하면 그 사이 다른 트랜잭션이 커밋한 값이 보일 수 있다.

### MVCC
- PostgreSQL은 MVCC(다중 버전 동시성 제어)로 행의 여러 버전을 둔다.
- 덕분에 **읽기는 쓰기를 막지 않고, 쓰기도 읽기를 막지 않는다.**
- 수정·삭제된 옛 버전 행은 바로 사라지지 않고 남아 있다가 `VACUUM`(보통 autovacuum)이 정리한다.

### 설정
```sql
BEGIN;
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
-- ...
COMMIT;
```
스프링에서는 `@Transactional(isolation = Isolation.REPEATABLE_READ)`.
