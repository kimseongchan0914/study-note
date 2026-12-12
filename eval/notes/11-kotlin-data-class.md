## Kotlin data class

DTO 만들 때 자바에선 getter, equals, hashCode, toString을 다 쓰거나 롬복을 썼는데 Kotlin은 `data`만 붙이면 된다.

```kotlin
data class User(val name: String, val age: Int)
```

### 자동으로 만들어 주는 것
- `equals()` / `hashCode()`: 프로퍼티 값이 같으면 같은 객체로 본다.
- `toString()`: `User(name=민수, age=17)` 형태
- `componentN()`: 구조 분해 선언용. `val (name, age) = user`
- `copy()`: 일부 값만 바꾼 새 객체. `user.copy(age = 18)`

### 중요한 규칙
- 위 함수들은 **주 생성자에 선언된 프로퍼티만** 가지고 만든다.
  ```kotlin
  data class User(val name: String) {
      var nickname: String = ""
  }
  ```
  여기서 `nickname`은 본문에 선언했으니까 equals, hashCode, toString, copy에 안 들어간다. nickname만 다른 두 User는 equals가 true!
- 주 생성자에 파라미터가 **최소 1개** 있어야 한다.
- 주 생성자 파라미터는 전부 `val` 또는 `var`여야 한다.
- data class는 `abstract`, `open`, `sealed`, `inner`가 될 수 없다. (다른 클래스를 상속하거나 인터페이스 구현은 됨)

### copy는 얕은 복사
```kotlin
data class Box(val items: MutableList<String>)
val a = Box(mutableListOf("x"))
val b = a.copy()
b.items.add("y")
println(a.items) // [x, y]
```
리스트 객체 자체는 같은 걸 가리켜서 a도 바뀐다. 그래서 data class 프로퍼티는 `val` + 읽기 전용 `List`로 두는 게 안전하다.

### `==` 와 `===`
- `==`: `equals()` 비교 (값이 같은지)
- `===`: 참조 비교 (같은 인스턴스인지)
- `User("a", 1) == User("a", 1)` → true, `===` → false

### JPA 엔티티에는?
- 엔티티에 data class를 쓰는 건 비추천.
  - equals/hashCode가 주 생성자 프로퍼티 전부를 쓰기 때문에 지연 로딩 연관 필드까지 건드릴 수 있고, toString도 연관 엔티티를 따라가다 순환 참조가 날 수 있다.
- 엔티티는 일반 class로, data class는 요청/응답 DTO에 쓰기.
