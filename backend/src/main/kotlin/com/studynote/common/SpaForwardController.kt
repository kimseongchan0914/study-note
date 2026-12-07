package com.studynote.common

import org.springframework.stereotype.Controller
import org.springframework.web.bind.annotation.GetMapping

/**
 * React Router 경로(`/login`, `/notes/3/quiz` …)를 index.html 로 포워드한다.
 * - 첫 세그먼트가 `api`·`actuator`·`error` 이면 매칭하지 않는다(API 404 는 JSON).
 * - 점(.)이 든 세그먼트는 매칭하지 않는다 → 정적 파일 핸들러가 처리(없으면 404 JSON).
 * PathPattern 은 `**` 뒤에 변수를 둘 수 없어 깊이별로 나열한다(앱 경로는 최대 3단).
 */
@Controller
class SpaForwardController {
    @GetMapping(
        "/",
        "/{a:$FIRST}",
        "/{a:$FIRST}/{b:$SEG}",
        "/{a:$FIRST}/{b:$SEG}/{c:$SEG}",
        "/{a:$FIRST}/{b:$SEG}/{c:$SEG}/{d:$SEG}",
        "/{a:$FIRST}/{b:$SEG}/{c:$SEG}/{d:$SEG}/{e:$SEG}",
    )
    fun forward(): String = "forward:/index.html"

    companion object {
        private const val SEG = "[^.]+"
        private const val FIRST = "(?!api$|actuator$|error$)[^.]+"
    }
}
