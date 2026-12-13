/**
 * MSW 시나리오 스위치. `?mock=limited|failed|stale|slow|quiz-…`로 켜고 localStorage에 남겨
 * 새로고침·화면 이동 뒤에도 유지한다. `?mock=default`(또는 off·none)로 끈다.
 * - limited: AI 하루 상한 도달(usage blocked, 생성 요청 429, 진행 중 생성은 LIMITED로 끝남)
 * - failed:  AI 생성이 도중에 실패(요약 AI_TEMPORARY, 퀴즈 AI_INVALID_OUTPUT)
 * - stale:   현재 퀴즈가 모두 오래됨(stale=true)
 * - slow:    모든 응답 3.5초 지연(Render 무료 서버 깨우는 중 흉내)
 * - summary-blocked / quiz-blocked: 그 기능만 막힘(구글 429, blockedReason PROVIDER). blocked는 false, 그 기능 생성 요청만 429
 * - quiz-*: 상세 퀴즈 카드 9가지 조합(DESIGN 3.4)을 모든 노트에 한 번 적용한다(QUIZ_SCENARIOS 참고).
 *   GENERATING은 저절로 끝나지 않고(화면 고정), 버튼을 누른 뒤의 흐름은 평소처럼 동작한다.
 */
export type QuizScenario =
  | 'quiz-new'
  | 'quiz-generating'
  | 'quiz-failed'
  | 'quiz-limited'
  | 'quiz-limited-open'
  | 'quiz-ready'
  | 'quiz-stale'
  | 'quiz-regenerating'
  | 'quiz-regen-failed'
  | 'quiz-regen-limited'
  | 'quiz-regen-limited-open'

export type Scenario = 'default' | 'limited' | 'failed' | 'stale' | 'slow' | 'summary-blocked' | 'quiz-blocked' | QuizScenario

/**
 * 퀴즈 카드 조합 시나리오. quiz: 없음(null)·있음·있음(오래됨), gen: quizGeneration.status,
 * quizBlocked: usage.quizBlocked(LIMITED에서 한도가 아직 막혔는지).
 */
export const QUIZ_SCENARIOS: Record<
  QuizScenario,
  { quiz: 'none' | 'fresh' | 'stale'; gen: 'IDLE' | 'GENERATING' | 'FAILED' | 'LIMITED'; quizBlocked?: boolean }
> = {
  'quiz-new': { quiz: 'none', gen: 'IDLE' },
  'quiz-generating': { quiz: 'none', gen: 'GENERATING' },
  'quiz-failed': { quiz: 'none', gen: 'FAILED' },
  'quiz-limited': { quiz: 'none', gen: 'LIMITED', quizBlocked: true },
  'quiz-limited-open': { quiz: 'none', gen: 'LIMITED' },
  'quiz-ready': { quiz: 'fresh', gen: 'IDLE' },
  'quiz-stale': { quiz: 'stale', gen: 'IDLE' },
  'quiz-regenerating': { quiz: 'stale', gen: 'GENERATING' },
  'quiz-regen-failed': { quiz: 'stale', gen: 'FAILED' },
  'quiz-regen-limited': { quiz: 'fresh', gen: 'LIMITED', quizBlocked: true },
  'quiz-regen-limited-open': { quiz: 'fresh', gen: 'LIMITED' },
}

export function isQuizScenario(s: Scenario): s is QuizScenario {
  return s in QUIZ_SCENARIOS
}

export const SCENARIOS: readonly Scenario[] = [
  'default',
  'limited',
  'failed',
  'stale',
  'slow',
  'summary-blocked',
  'quiz-blocked',
  ...(Object.keys(QUIZ_SCENARIOS) as QuizScenario[]),
]
export const SCENARIO_STORAGE_KEY = 'study-note:mock-scenario'

let current: Scenario = 'default'

export function parseScenario(value: string | null | undefined): Scenario | null {
  if (value == null) return null
  const v = value.trim().toLowerCase()
  if (v === '' || v === 'off' || v === 'none') return 'default'
  return (SCENARIOS as readonly string[]).includes(v) ? (v as Scenario) : null
}

export function getScenario(): Scenario {
  return current
}

export function setScenario(next: Scenario): void {
  current = next
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** URL `?mock=` 우선, 없으면 localStorage. 정한 값을 localStorage에 남긴다. */
export function initScenario(search: string): Scenario {
  const storage = safeStorage()
  const fromUrl = parseScenario(new URLSearchParams(search).get('mock'))
  const fromStorage = parseScenario(storage?.getItem(SCENARIO_STORAGE_KEY))
  const next = fromUrl ?? fromStorage ?? 'default'
  try {
    if (next === 'default') storage?.removeItem(SCENARIO_STORAGE_KEY)
    else storage?.setItem(SCENARIO_STORAGE_KEY, next)
  } catch {
    // 저장소를 못 써도 이번 페이지에서는 시나리오가 동작한다.
  }
  setScenario(next)
  return next
}
