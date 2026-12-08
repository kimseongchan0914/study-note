/**
 * MSW 시나리오 스위치. `?mock=limited|failed|stale|slow`로 켜고 localStorage에 남겨
 * 새로고침·화면 이동 뒤에도 유지한다. `?mock=default`(또는 off·none)로 끈다.
 * - limited: AI 하루 상한 도달(usage blocked, 생성 요청 429, 진행 중 생성은 LIMITED로 끝남)
 * - failed:  AI 생성이 도중에 실패(요약 AI_TEMPORARY, 퀴즈 AI_INVALID_OUTPUT)
 * - stale:   현재 퀴즈가 모두 오래됨(stale=true)
 * - slow:    모든 응답 3.5초 지연(Render 무료 서버 깨우는 중 흉내)
 * - summary-blocked / quiz-blocked: 그 기능만 막힘(구글 429, blockedReason PROVIDER). blocked는 false, 그 기능 생성 요청만 429
 */
export type Scenario = 'default' | 'limited' | 'failed' | 'stale' | 'slow' | 'summary-blocked' | 'quiz-blocked'

export const SCENARIOS: readonly Scenario[] = ['default', 'limited', 'failed', 'stale', 'slow', 'summary-blocked', 'quiz-blocked']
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
