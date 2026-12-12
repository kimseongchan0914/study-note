# AI 사용 안내

- Gemini API **무료 등급**을 쓴다. 유료 결제 수단은 등록하지 않는다.
- 하루 AI 호출 상한은 **최대 50회, 기본 20회**(`AI_DAILY_LIMIT`, ARCHITECTURE §8)이며 요약과 퀴즈를 합산한다. 재생성(요약 "다시 생성" + 퀴즈 "다시 만들기" 합산)은 하루 기본 5회(`AI_DAILY_REGEN_LIMIT`)다.
- 횟수는 서버가 실제로 Gemini를 부르는 호출 1번을 1회로 센다. 형식 재시도·근거 재요청·429 백오프 재시도도 각각 1회다(ARCHITECTURE §4).
- 무료 등급 한도(구글 429)는 모델별로 따로 걸린다. 요약 모델과 퀴즈 모델은 따로 막히고, 막힌 모델은 다음 태평양 자정까지 호출하지 않는다(ARCHITECTURE §6).
- 기본 20회는 무료 RPD를 아직 모르기 때문에 정한 보수적인 값이다. 배포 후 오너가 AI Studio의 Rate Limits 화면에서 두 모델의 실제 무료 RPD를 확인하면 `AI_DAILY_LIMIT`를 min(50, RPD의 80%)로 다시 맞춘다.
- 상한이나 무료 등급 한도를 넘으면 생성을 막고 사용자에게 안내한다. 노트 작성·퀴즈 풀기는 계속 할 수 있다.
- 모델 이름은 환경변수로만 정한다. 퀴즈 `gemini-3.6-flash`(`GEMINI_QUIZ_MODEL`), 요약 `gemini-3.5-flash-lite`(`GEMINI_SUMMARY_MODEL`). 코드에 유료 전용 모델이나 경로를 두지 않는다.
- API 키는 `GEMINI_API_KEY` 서버 환경변수(운영은 Render)에만 둔다. 레포·이미지·설정 파일·로그에 넣지 않는다.
- 키는 Gemini 요청의 `x-goog-api-key` 헤더로만 보낸다. URL(`?key=`)에는 넣지 않는다(ARCHITECTURE §9).
- 무료 등급에서는 입력한 내용이 Google의 서비스 개선에 사용될 수 있다. 민감한 정보는 입력하지 않도록 안내한다.
