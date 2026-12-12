## JPA N+1 문제와 해결법

### 상황
게시글(Post)과 작성자(Member). 게시글 목록 화면에서 작성자 이름도 보여 준다.

```kotlin
@Entity
class Member(
    @Id @GeneratedValue
    val id: Long? = null,
    val name: String,
)

@Entity
class Post(
    @Id @GeneratedValue
    val id: Long? = null,
    val title: String,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "member_id")
    val member: Member,

    @OneToMany(mappedBy = "post")
    val comments: MutableList<Comment> = mutableListOf(),
)
```

```kotlin
val posts = postRepository.findAll()      // SELECT * FROM post  → 1번
posts.forEach { println(it.member.name) } // 게시글마다 SELECT * FROM member WHERE id = ? → N번
```

- 처음 쿼리 1번으로 게시글 N개를 가져왔는데, 각 게시글의 작성자를 꺼낼 때마다 쿼리가 1번씩 더 나가서 **총 1 + N번**. 그래서 N+1 문제.
- 정확히는, 작성자가 같은 게시글이 여러 개면 이미 1차 캐시에 있는 Member는 다시 조회하지 않는다. 최악의 경우(작성자가 전부 다를 때) N번.

### EAGER로 바꾸면 해결될까? → 아니다
- `@ManyToOne(fetch = FetchType.EAGER)`로 바꿔도 `findAll()`처럼 **JPQL로 조회하면** JPQL은 SQL로 그대로 번역돼서 post만 먼저 가져온다.
- 그다음 EAGER니까 바로 각 member를 조회 → 여전히 N+1. 지연이냐 즉시냐는 쿼리가 나가는 **시점**만 바꿀 뿐이다.
- (`em.find()`로 한 건 조회할 때는 Hibernate가 조인으로 한 번에 가져오기도 한다. 목록 조회랑 다름.)

---

### 해결 1. 페치 조인 (fetch join)

```kotlin
interface PostRepository : JpaRepository<Post, Long> {
    @Query("select p from Post p join fetch p.member")
    fun findAllWithMember(): List<Post>
}
```
- 실행되는 SQL: `SELECT p.*, m.* FROM post p INNER JOIN member m ON m.id = p.member_id`
- 연관 엔티티까지 **쿼리 한 번**에 가져와서 프록시가 아닌 진짜 Member가 채워진다.
- `join fetch`는 내부 조인이라 member가 없는 post는 빠진다. 빠지면 안 되면 `left join fetch`.

#### 컬렉션 페치 조인 주의점
```kotlin
@Query("select p from Post p join fetch p.comments")
fun findAllWithComments(): List<Post>
```
- 일대다 조인이라 SQL 결과 행이 댓글 수만큼 늘어난다(게시글 1개에 댓글 3개면 3행).
- Hibernate 5까지는 같은 Post가 중복으로 들어와서 `select distinct p`를 붙였다. **Hibernate 6부터는 같은 엔티티 중복을 자동으로 걸러 줘서** `distinct`를 안 붙여도 된다. (스프링 부트 3은 Hibernate 6)
- **컬렉션 페치 조인 + 페이징(`setFirstResult`/`setMaxResults`, `Pageable`)을 같이 쓰면** DB에서 페이징하지 않고 전부 메모리로 가져온 다음 메모리에서 자른다. 경고 로그가 남고, 데이터가 많으면 메모리가 터질 수 있다. → 쓰지 말기.
- 컬렉션(`List`, bag) 두 개를 동시에 페치 조인하면 `MultipleBagFetchException`이 난다. 컬렉션 페치 조인은 하나만.

### 해결 2. @EntityGraph

```kotlin
interface PostRepository : JpaRepository<Post, Long> {
    @EntityGraph(attributePaths = ["member"])
    override fun findAll(): List<Post>
}
```
- JPQL을 안 쓰고 애너테이션으로 페치 조인 효과. 메서드 이름 쿼리(`findByTitle`)에도 붙일 수 있다.
- `@EntityGraph`는 **left outer join**으로 가져온다.

### 해결 3. 배치 사이즈 (컬렉션 + 페이징일 때)

```yaml
spring:
  jpa:
    properties:
      hibernate:
        default_batch_fetch_size: 100
```
또는 필드에 `@BatchSize(size = 100)`.

- 지연 로딩 프록시를 초기화할 때 하나씩 조회하지 않고, 영속성 컨텍스트에 있는 같은 종류 프록시들의 id를 모아서 **IN 쿼리**로 한 번에 가져온다.
  ```sql
  SELECT * FROM comment WHERE post_id IN (?, ?, ?, ... )
  ```
- 게시글 N개 → 쿼리 수가 `1 + N`에서 `1 + ceil(N / 100)`으로 줄어든다.
- 장점: post 쿼리는 그대로라 **페이징이 정상 동작**한다. 컬렉션 페치 조인을 못 쓰는 경우에 이걸 쓴다.
- 보통 100~1000 사이로 잡는다. 너무 크면 IN 절이 길어져 DB 부담.

---

### 정리 표

| 방법 | 쿼리 수 | 페이징 | 비고 |
|---|---|---|---|
| 아무것도 안 함 | 1 + N | 가능 | N+1 발생 |
| 페치 조인 (ToOne) | 1 | 가능 | 제일 먼저 고려 |
| 페치 조인 (ToMany) | 1 | **불가(메모리 페이징)** | 컬렉션 1개만 |
| @EntityGraph | 1 | ToOne은 가능 | left outer join |
| batch fetch size | 1 + ceil(N/size) | 가능 | 컬렉션 + 페이징 해결 |

### 내 결론
1. 연관관계는 전부 LAZY.
2. ToOne 관계는 페치 조인이나 `@EntityGraph`로 한 번에.
3. ToMany 관계는 `default_batch_fetch_size`를 깔아 두고, 페이징 없을 때만 페치 조인.
4. 쿼리 로그(`spring.jpa.show-sql` 또는 `logging.level.org.hibernate.SQL=debug`)를 켜서 실제 몇 번 나가는지 꼭 눈으로 확인.
