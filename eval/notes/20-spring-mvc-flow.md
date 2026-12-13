## 스프링 MVC 요청 처리 흐름 (필터, 인터셉터, 예외 처리까지)

`@RestController`에 메서드 하나 만들면 그냥 되니까 안에서 뭐가 도는지 몰랐음. 요청 하나가 들어와서 JSON이 나갈 때까지 순서대로 정리.

### 전체 순서

```
클라이언트
  → 서블릿 컨테이너(톰캣)
  → 필터 체인 (Filter)
  → DispatcherServlet
      1. HandlerMapping 으로 처리할 컨트롤러 메서드(핸들러)를 찾음
      2. 인터셉터 preHandle
      3. HandlerAdapter 로 컨트롤러 메서드 호출
           - 컨트롤러 실행
           - (@ResponseBody면) 반환값을 메시지 컨버터가 응답 본문에 씀
      4. 인터셉터 postHandle
      5. (뷰를 쓰면) ViewResolver로 뷰를 찾아 렌더링
      6. 인터셉터 afterCompletion
  → 필터 체인 (돌아 나옴)
  → 클라이언트
```

### DispatcherServlet
- **프론트 컨트롤러.** 모든 요청을 먼저 받아서 알맞은 컨트롤러로 나눠 준다.
- 스프링 부트는 `DispatcherServlet`을 자동으로 등록하고 기본 경로를 `/`로 매핑한다.

### HandlerMapping, HandlerAdapter
- `HandlerMapping`: URL과 HTTP 메서드를 보고 처리할 핸들러를 찾는다. `@RequestMapping`(`@GetMapping` 등)은 `RequestMappingHandlerMapping`이 담당.
- `HandlerAdapter`: 찾은 핸들러를 호출하는 어댑터. `@RequestMapping` 메서드는 `RequestMappingHandlerAdapter`가 호출하고, 이때 파라미터(`@PathVariable`, `@RequestBody` 등)를 만들어 넣는다.
- 왜 어댑터가 따로 있냐: 핸들러 종류가 여러 가지라도 DispatcherServlet은 어댑터만 알면 되게 하려고.

### 뷰 vs 메시지 컨버터
- `@Controller` + 문자열 반환 → `ViewResolver`가 뷰 이름을 실제 템플릿으로 찾아 HTML 렌더링.
- `@ResponseBody`가 붙으면 뷰를 안 쓰고 **`HttpMessageConverter`** 가 반환 객체를 응답 본문에 직접 쓴다.
- `@RestController` = `@Controller` + `@ResponseBody`.
- 객체 → JSON 변환은 Jackson 기반의 `MappingJackson2HttpMessageConverter`가 한다. 요청의 `Accept` 헤더와 반환 타입을 보고 컨버터를 고른다.
- 요청 쪽도 마찬가지로 `@RequestBody`는 메시지 컨버터가 JSON 본문 → 객체로 바꾼다. `Content-Type`을 보고 컨버터를 고른다.

### 파라미터 받는 방법

```kotlin
@RestController
@RequestMapping("/api/notes")
class NoteController(private val noteService: NoteService) {

    @GetMapping("/{id}")
    fun get(@PathVariable id: Long): NoteResponse =
        noteService.get(id)

    @GetMapping
    fun list(
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(required = false) tag: String?,
    ): List<NoteResponse> = noteService.list(page, tag)

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(@RequestBody @Valid req: CreateNoteRequest): NoteResponse =
        noteService.create(req)
}
```

| 애너테이션 | 어디서 꺼내나 | 예 |
|---|---|---|
| `@PathVariable` | URL 경로 일부 | `/api/notes/3` 의 `3` |
| `@RequestParam` | 쿼리 스트링, 폼 데이터 | `?page=0&tag=JPA` |
| `@RequestBody` | 요청 본문(JSON) | `{"title": "..."}` |
| `@RequestHeader` | 요청 헤더 | `User-Agent` |

- `@RequestParam`은 기본이 `required = true`라서 값이 없으면 400. Kotlin에서 nullable 타입(`String?`)으로 받으면 필수가 아니게 취급된다.
- `@Valid`를 붙이면 Bean Validation(`@NotBlank` 등)으로 검증하고, 실패하면 `MethodArgumentNotValidException`이 나서 기본 400 응답.

---

### 필터 vs 인터셉터

| | 필터 (Filter) | 인터셉터 (HandlerInterceptor) |
|---|---|---|
| 소속 | 서블릿 표준 | 스프링 MVC |
| 위치 | DispatcherServlet **앞** | DispatcherServlet **안**, 컨트롤러 호출 앞뒤 |
| 알 수 있는 것 | 요청·응답 객체 | + 어떤 핸들러(컨트롤러 메서드)가 호출될지 |
| 대표 용도 | 인코딩, 보안(스프링 시큐리티), 요청 로깅 | 로그인 체크, 권한 체크, 공통 모델 처리 |
| 다음으로 넘기기 | `chain.doFilter(req, res)` 호출 | `preHandle`이 `true` 반환 |

- 스프링 시큐리티는 **필터** 기반이다. 그래서 인증 실패는 컨트롤러나 인터셉터까지 오지도 않는다.

#### 인터셉터 메서드 3개
```kotlin
class LoginCheckInterceptor : HandlerInterceptor {
    override fun preHandle(req: HttpServletRequest, res: HttpServletResponse, handler: Any): Boolean {
        val loggedIn = req.getSession(false)?.getAttribute("userId") != null
        if (!loggedIn) {
            res.status = 401
            return false // 여기서 끝. 컨트롤러 호출 안 함
        }
        return true
    }

    override fun postHandle(req: HttpServletRequest, res: HttpServletResponse, handler: Any, mv: ModelAndView?) {
        // 컨트롤러 정상 실행 후. 예외가 나면 호출 안 됨
    }

    override fun afterCompletion(req: HttpServletRequest, res: HttpServletResponse, handler: Any, ex: Exception?) {
        // 요청 완료 후 항상. 예외가 났으면 ex에 들어 있음
    }
}
```
- `preHandle`: 핸들러를 찾은 뒤, HandlerAdapter가 컨트롤러를 호출하기 **전**. DispatcherServlet이 부른다. `false`를 반환하면 그 뒤(컨트롤러, 다른 인터셉터)가 실행되지 않는다.
- `postHandle`: 컨트롤러 호출 **후**, 뷰 렌더링 전(`@ResponseBody`면 본문은 이미 써진 뒤). 컨트롤러에서 **예외가 나면 호출되지 않는다.**
- `afterCompletion`: 요청 처리가 다 끝난 뒤 **예외가 나도 호출된다**(단, 그 인터셉터의 `preHandle`이 `true`를 반환했을 때만). 리소스 정리, 실행 시간 로그에 좋음.
- 참고: `@ResponseBody` 응답은 HandlerAdapter가 컨트롤러 반환값을 처리하는 단계에서 메시지 컨버터가 이미 본문을 쓰기 때문에 `postHandle`에서 응답 본문을 바꿀 수 없다.

등록:
```kotlin
@Configuration
class WebConfig : WebMvcConfigurer {
    override fun addInterceptors(registry: InterceptorRegistry) {
        registry.addInterceptor(LoginCheckInterceptor())
            .addPathPatterns("/api/**")
            .excludePathPatterns("/api/auth/**")
    }
}
```

---

### 예외 처리

```kotlin
@RestControllerAdvice
class GlobalExceptionHandler {

    @ExceptionHandler(NoteNotFoundException::class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    fun handleNotFound(e: NoteNotFoundException) = ErrorResponse("NOTE_NOT_FOUND", e.message)
}
```
- `@ExceptionHandler`: 컨트롤러에서 던진 예외를 잡아 응답으로 바꾼다. 컨트롤러 클래스 안에 두면 그 컨트롤러에만 적용.
- `@ControllerAdvice` / `@RestControllerAdvice`: 여러 컨트롤러에 **전역으로** 적용. `@RestControllerAdvice` = `@ControllerAdvice` + `@ResponseBody`.
- 같은 예외에 컨트롤러 안 핸들러와 전역 핸들러가 둘 다 있으면 **컨트롤러 안의 것이 우선**.
- 필터에서 난 예외는 DispatcherServlet 밖이라 `@ExceptionHandler`로 못 잡는다.

### 요약
1. 필터 → DispatcherServlet → HandlerMapping → preHandle → HandlerAdapter로 컨트롤러 실행 → (@ResponseBody면) 메시지 컨버터가 본문 작성 → postHandle → (뷰를 쓰면) 뷰 렌더링 → afterCompletion
2. JSON 응답은 ViewResolver가 아니라 HttpMessageConverter가 만든다.
3. 인증·보안은 필터(시큐리티), 컨트롤러 단위 공통 처리는 인터셉터.
