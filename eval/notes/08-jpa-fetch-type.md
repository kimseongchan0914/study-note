## JPA 지연 로딩 vs 즉시 로딩

연관관계에 있는 엔티티를 언제 가져오냐의 차이.

### FetchType
- `FetchType.EAGER` 즉시 로딩: 엔티티를 조회할 때 연관 엔티티도 같이 조회
- `FetchType.LAZY` 지연 로딩: 연관 엔티티는 **프록시**로 두고, 실제로 그 값을 쓸 때 조회

### 기본값 (외우기)
| 애너테이션 | 기본 fetch |
|---|---|
| `@ManyToOne` | EAGER |
| `@OneToOne` | EAGER |
| `@OneToMany` | LAZY |
| `@ManyToMany` | LAZY |

규칙: 끝이 `ToOne`이면 EAGER, `ToMany`면 LAZY.

### 프록시
- 지연 로딩일 때 연관 필드에는 실제 엔티티를 상속한 가짜 객체(프록시)가 들어간다.
- 프록시의 메서드를 처음 호출하면 영속성 컨텍스트에 초기화를 요청하고, 그때 DB 조회가 나간다.
- 단, 프록시에서 id를 꺼내는 건 이미 알고 있는 값이라 보통 조회가 안 나간다.
- `em.getReference()`도 DB 조회 없이 프록시를 돌려준다. (`em.find()`는 바로 조회)
- 프록시는 원본을 상속한 타입이라 타입 비교할 때 `==` 대신 `instanceof`를 써야 안전하다.

### LazyInitializationException
- 영속성 컨텍스트가 이미 닫힌 뒤(트랜잭션 끝난 뒤, 준영속 상태)에 프록시를 초기화하려고 하면 터진다.
- 예: 서비스에서 트랜잭션 끝나고 컨트롤러에서 `member.team.name`을 꺼낼 때.
- 해결: 트랜잭션 안에서 필요한 걸 다 조회하기(페치 조인), 또는 DTO로 바꿔서 넘기기.

### 실무 권장
- **모든 연관관계는 LAZY로.**
- 이유
  - EAGER는 예상 못 한 SQL이 나간다. 엔티티 하나 조회했는데 조인이 줄줄이 붙음.
  - JPQL로 목록을 조회하면 EAGER 연관 때문에 각 행마다 추가 쿼리가 나가서 N+1 문제가 생긴다.
- 그래서 `@ManyToOne(fetch = FetchType.LAZY)`처럼 ToOne 쪽은 직접 LAZY로 바꿔 줘야 한다.
- 같이 필요할 때는 페치 조인(`join fetch`)이나 `@EntityGraph`로 한 번에 가져온다.
