## Kotlin 스코프 함수 let, run, with, apply, also

다섯 개가 비슷해 보여서 맨날 헷갈림. 결국 차이는 두 가지뿐이다.
1. 블록 안에서 객체를 **뭐라고 부르나**: `this`(수신 객체) vs `it`(인자)
2. 함수가 **뭘 돌려주나**: 람다의 마지막 식 결과 vs 객체 자기 자신

### 한눈에 보기

| 함수 | 객체 참조 | 반환값 | 확장 함수? |
|---|---|---|---|
| `let` | `it` | 람다 결과 | O |
| `run` | `this` | 람다 결과 | O (확장 없는 버전도 있음) |
| `with` | `this` | 람다 결과 | X (`with(obj) { }`처럼 인자로 넘김) |
| `apply` | `this` | **객체 자신** | O |
| `also` | `it` | **객체 자신** | O |

외우는 팁
- `apply`, `also` → "객체 자신 반환" (설정하고 그대로 넘기기)
- `let`, `also` → `it` ("let은 it"으로 외우고 also만 따로 기억)
- 나머지(`run`, `with`, `apply`)는 `this`

---

### let
```kotlin
val length: Int? = name?.let {
    println("이름: $it")
    it.length          // 마지막 식이 반환값
}
```
- `?.let { }` 조합으로 **null이 아닐 때만** 실행하는 데 제일 많이 씀.
- 결과를 다른 값으로 바꿀 때(변환).
- `it` 대신 이름 붙이기 가능: `name?.let { n -> n.length }`

### run
```kotlin
val result = service.run {
    port = 8080
    query(request) // 이 값이 result
}
```
- 객체 설정과 결과 계산을 한 번에 할 때.
- 확장 없는 `run { }`은 그냥 식이 필요한 자리에 여러 줄 블록을 넣을 때 씀:
  ```kotlin
  val hex = run {
      val digits = "0-9"
      val letters = "A-Fa-f"
      Regex("[$digits$letters]+")
  }
  ```

### with
```kotlin
val text = with(StringBuilder()) {
    append("안녕")
    append("하세요")
    toString()     // 반환값
}
```
- 확장 함수가 아니라서 `obj.with { }`가 아니라 `with(obj) { }`.
- "이 객체로 이것저것 한다"는 느낌. 결과가 필요 없거나 null 아닌 객체에 씀.

### apply
```kotlin
val user = User().apply {
    name = "민수"
    age = 17
}  // user는 설정이 끝난 User 객체
```
- **객체 초기화·설정**에 씀. 반환이 객체 자신이라 바로 변수에 넣거나 체이닝 가능.
- 블록 안이 `this`라서 프로퍼티 이름만 쓰면 된다.

### also
```kotlin
val numbers = mutableListOf(1, 2, 3)
    .also { println("추가 전: $it") }
    .apply { add(4) }
```
- 객체를 바꾸지 않고 **부가 작업**(로그, 검증) 끼워 넣을 때. "그리고 또(also) 이것도 해"
- 반환이 객체 자신이라 체인 중간에 넣어도 흐름이 안 바뀐다.

---

### 헷갈리는 예제 (결과 맞히기)

```kotlin
val a = "kotlin".let { it.uppercase() }   // "KOTLIN" (람다 결과)
val b = "kotlin".also { it.uppercase() }  // "kotlin" (객체 자신. uppercase 결과는 버려짐)
val c = "kotlin".run { length }           // 6
val d = "kotlin".apply { length }         // "kotlin"
val e = with("kotlin") { first() }        // 'k'
```
- `b`가 제일 많이 틀리는 거. `also`는 블록 안에서 뭘 계산하든 원래 객체를 돌려준다. 그리고 String은 불변이라 `uppercase()`는 원본을 안 바꾼다.

### 언제 뭘 쓰나 (내 기준)

| 하고 싶은 것 | 쓸 함수 |
|---|---|
| null 아닐 때만 실행 | `?.let` |
| 객체 만들고 프로퍼티 설정 | `apply` |
| 로그·검증 끼워 넣기 | `also` |
| 객체로 계산해서 결과 얻기 | `run` 또는 `with` |
| 여러 줄 식을 값으로 | 확장 없는 `run` |

### 주의
- 중첩하지 말기. `apply` 안에 `run` 안에 `let`... 하면 `this`/`it`가 누구인지 알 수 없게 된다.
- `this`를 쓰는 함수 안에서는 바깥 클래스 프로퍼티와 이름이 겹치면 헷갈린다. 필요하면 `this@MyClass.name`처럼 라벨로 바깥 `this`를 지정.
- 스코프 함수는 전부 `inline` 함수라 람다 객체를 만드는 성능 비용이 거의 없다.
