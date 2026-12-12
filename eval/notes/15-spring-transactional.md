## @Transactional 제대로 알기

프로젝트 하다가 롤백이 안 돼서 한참 헤맸던 거 정리. 결론부터: **프록시 + 언체크 예외 + 전파 속성** 세 개만 제대로 알면 대부분 해결됨.

---

### 1. 동작 원리: 프록시

스프링은 `@Transactional`이 붙은 빈을 그대로 등록하지 않고, 그 빈을 감싼 **프록시 객체**를 등록한다. 다른 빈이 주입받는 것도 프록시다.

프록시가 하는 일(대략)
```kotlin
// 실제 코드가 아니라 개념 설명용
fun placeOrder(cmd: OrderCommand) {
    val status = transactionManager.getTransaction(definition) // 트랜잭션 시작
    try {
        target.placeOrder(cmd)            // 진짜 객체의 메서드 호출
        transactionManager.commit(status) // 정상 끝 → 커밋
    } catch (e: RuntimeException) {
        transactionManager.rollback(status) // 런타임 예외 → 롤백
        throw e
    }
}
```

- 트랜잭션을 실제로 시작·커밋·롤백하는 건 `PlatformTransactionManager`. JPA를 쓰면 스프링 부트가 `JpaTransactionManager`를 자동으로 등록해 준다.
- 클래스에 붙이면 그 클래스의 모든 (프록시가 가로챌 수 있는) 메서드에 적용, 메서드에 붙이면 그 메서드만. 둘 다 있으면 **메서드 쪽 설정이 우선**.

### 2. 주의: 내부 호출(self-invocation)

```kotlin
@Service
class OrderService(private val orderRepository: OrderRepository) {

    fun placeAll(cmds: List<OrderCommand>) {
        cmds.forEach { place(it) } // this.place() → 프록시를 안 거침!
    }

    @Transactional
    fun place(cmd: OrderCommand) {
        orderRepository.save(Order.from(cmd))
    }
}
```

- 바깥에서 `orderService.placeAll()`을 부르면 프록시를 지나지만, `placeAll` 안에서 `place()`를 부르는 건 **자기 자신(`this`)의 메서드를 직접 호출**하는 거라 프록시를 안 거친다.
- 결과: `place()`의 `@Transactional`이 **적용되지 않는다.** 오류도 안 나서 더 무섭다.
- 해결
  - 트랜잭션이 필요한 메서드를 **별도 빈(클래스)으로 분리**해서 주입받아 호출 (제일 깔끔)
  - 또는 바깥 메서드(`placeAll`)에 `@Transactional`을 붙이기
- 같은 이유로, 기본 프록시 방식에서는 `private` 메서드에 붙인 `@Transactional`도 동작하지 않는다. 스프링 5까지는 `public` 메서드에만 적용됐고, 스프링 6(부트 3)부터는 클래스 기반(CGLIB) 프록시라면 `protected`, package-private 메서드에도 적용된다. 그리고 Kotlin 클래스는 기본이 final이라 프록시(CGLIB 상속)를 만들 수 없는데, 스프링 부트 Kotlin 프로젝트는 `kotlin-spring`(all-open) 플러그인이 `@Component`, `@Transactional` 등이 붙은 클래스를 자동으로 open 해 줘서 괜찮다.

### 3. 롤백 규칙 (제일 많이 틀림)

| 예외 종류 | 기본 동작 |
|---|---|
| `RuntimeException`과 그 하위 (언체크) | **롤백** |
| `Error` | **롤백** |
| 체크 예외 (`Exception` 하위인데 `RuntimeException`이 아닌 것, 예: `IOException`) | **커밋** |

- 체크 예외가 터져도 기본은 커밋된다! 자바 기준 규칙인데 Kotlin에서도 똑같이 적용된다. Kotlin은 체크 예외 개념이 없어서 `throws`를 안 써도 되니까 더 놓치기 쉽다.
- 체크 예외에도 롤백하고 싶으면
  ```kotlin
  @Transactional(rollbackFor = [Exception::class])
  ```
- 반대로 특정 런타임 예외에 롤백하지 않으려면 `noRollbackFor`.
- 예외를 메서드 안에서 `try-catch`로 잡고 삼켜 버리면 프록시는 예외를 못 보니까 정상으로 보고 커밋한다.

### 4. 전파 속성 (propagation)

이미 트랜잭션이 진행 중일 때 또 `@Transactional` 메서드를 호출하면 어떻게 할지.

| 속성 | 기존 트랜잭션 있을 때 | 없을 때 |
|---|---|---|
| `REQUIRED` (기본값) | 참여 | 새로 시작 |
| `REQUIRES_NEW` | 기존 걸 **잠시 중단**하고 새로 시작 | 새로 시작 |
| `SUPPORTS` | 참여 | 트랜잭션 없이 실행 |
| `MANDATORY` | 참여 | 예외 발생 |
| `NOT_SUPPORTED` | 기존 걸 중단하고 트랜잭션 없이 실행 | 트랜잭션 없이 실행 |
| `NEVER` | 예외 발생 | 트랜잭션 없이 실행 |
| `NESTED` | 세이브포인트를 만들고 중첩 실행 | 새로 시작 |

#### REQUIRED에서 생기는 함정
- 바깥 A(REQUIRED) → 안쪽 B(REQUIRED)는 **같은 물리 트랜잭션**이다.
- B에서 런타임 예외가 나면 트랜잭션에 **rollback-only** 표시가 붙는다.
- A가 그 예외를 `try-catch`로 잡고 정상 종료해도, 커밋할 때 rollback-only 때문에 결국 롤백되고 `UnexpectedRollbackException`이 터진다.
- B의 실패와 상관없이 A는 커밋하고 싶으면 B를 `REQUIRES_NEW`로 분리해야 한다. (예: 실패 로그 저장)

#### REQUIRES_NEW 주의
- 새 트랜잭션은 **DB 커넥션을 하나 더** 쓴다. 바깥 트랜잭션이 커넥션을 쥔 채로 기다리니까, 동시 요청이 많으면 커넥션 풀이 바닥날 수 있다.

### 5. readOnly

```kotlin
@Transactional(readOnly = true)
fun findOrders(userId: Long): List<OrderResponse> = ...
```
- 조회 전용이라는 힌트.
- JPA(Hibernate)에서는 플러시를 하지 않아서 **변경 감지(스냅샷 비교) 비용이 줄어든다.** 실수로 엔티티 값을 바꿔도 UPDATE가 안 나간다.
- 자주 쓰는 패턴: 클래스에 `@Transactional(readOnly = true)`, 쓰기 메서드에만 `@Transactional`을 따로 붙이기. 메서드 쪽이 우선이라 쓰기 메서드는 일반 트랜잭션이 된다.

### 6. 기타 옵션
- `isolation`: 격리 수준. 기본은 `Isolation.DEFAULT` = DB 기본값을 따름(PostgreSQL이면 READ COMMITTED).
- `timeout`: 초 단위 제한 시간. 기본은 제한 없음(-1, 트랜잭션 시스템 기본값).

### 체크리스트
- [ ] 같은 클래스 안에서 호출하고 있지 않나?
- [ ] private 메서드는 아닌가?
- [ ] 던지는 예외가 체크 예외는 아닌가? (그럼 rollbackFor)
- [ ] 예외를 catch로 삼키고 있지 않나?
- [ ] 안쪽 메서드 실패를 바깥에서 잡고 있다면 REQUIRES_NEW가 필요한가?
