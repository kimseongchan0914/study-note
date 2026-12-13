/**
 * 퀴즈 풀이 중 고른 답을 sessionStorage에 남겨 새로고침해도 이어서 풀게 한다(퀴즈 id별 키).
 * 제출에 성공하면 지운다. 저장소를 못 쓰면(사생활 보호 모드, 차단) 조용히 넘어간다: 화면은 로컬 state만으로 동작한다.
 */

export interface SavedAnswers {
  /** 문항 순서대로 고른 보기 번호 0~3, 안 고른 문항은 null */
  answers: (number | null)[]
  /** 보던 문항 번호(0부터) */
  index: number
}

export function answersKey(quizId: number): string {
  return `study-note:quiz-answers:${quizId}`
}

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/** 문항 수(count)에 맞는 값만 돌려준다. 없거나 모양이 다르면 빈 답. */
export function loadAnswers(quizId: number, count: number): SavedAnswers {
  const empty: SavedAnswers = { answers: Array<number | null>(count).fill(null), index: 0 }
  try {
    const raw = storage()?.getItem(answersKey(quizId))
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<SavedAnswers>
    if (!Array.isArray(parsed.answers) || parsed.answers.length !== count) return empty
    const answers = parsed.answers.map((a) => (Number.isInteger(a) && (a as number) >= 0 && (a as number) <= 3 ? (a as number) : null))
    const index = Number.isInteger(parsed.index) ? Math.min(Math.max(parsed.index as number, 0), count - 1) : 0
    return { answers, index }
  } catch {
    return empty
  }
}

export function saveAnswers(quizId: number, value: SavedAnswers): void {
  try {
    storage()?.setItem(answersKey(quizId), JSON.stringify(value))
  } catch {
    // 저장 못 해도 풀이는 계속된다(새로고침하면 처음부터).
  }
}

export function clearAnswers(quizId: number): void {
  try {
    storage()?.removeItem(answersKey(quizId))
  } catch {
    // 무시
  }
}
