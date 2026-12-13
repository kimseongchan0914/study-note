## Kotlin 널 안전성

Kotlin은 타입에 null 가능 여부가 들어간다.
- `String` → null 못 넣음. 넣으면 컴파일 오류.
- `String?` → null 넣을 수 있음.

### 연산자 정리
- `?.` 안전 호출: 왼쪽이 null이면 호출 안 하고 결과가 null.
  - `val len = name?.length` → name이 null이면 len도 null
- `?:` 엘비스 연산자: 왼쪽이 null이면 오른쪽 값을 쓴다.
  - `val len = name?.length ?: 0`
- `!!` 널 아님 단언: null이면 `NullPointerException`이 터진다. 웬만하면 안 쓰기.
- `?.let { }`: null이 아닐 때만 블록 실행.

### 스마트 캐스트
```kotlin
if (name != null) {
    println(name.length) // 여기선 String으로 취급
}
```
null 검사 후에는 컴파일러가 알아서 non-null 타입으로 바꿔 준다.

### lateinit
- `lateinit var`는 나중에 초기화할 non-null 프로퍼티에 쓴다.
- `var`만 가능, `Int` 같은 기본 타입엔 못 씀.
- 초기화 전에 읽으면 `UninitializedPropertyAccessException`.
