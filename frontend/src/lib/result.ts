/** 결과 경로(DESIGN 2장). 퀴즈 풀기 화면(#16)은 제출 후 여기로 이동하며 state로 제출 응답을 넘길 수 있다. */
export function resultPath(noteId: number, attemptId: number): string {
  return `/notes/${noteId}/quiz/result/${attemptId}`
}

/** 점수 아래 한 줄(DESIGN 3.6). 5문항 기준 "4"(하나 틀림)를 문항 수와 상관없이 total-1로 본다. */
export function scoreMessage(score: number, total: number): string {
  if (score >= total) return '잘했어요'
  if (score === total - 1) return '거의 다 맞았어요'
  return '노트를 다시 읽어 볼까요?'
}
