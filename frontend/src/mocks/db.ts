import type {
  AiUsage,
  Attempt,
  FailReason,
  NoteDetail,
  NoteListItem,
  QuizGenerationStatus,
  QuizQuestion,
  SummaryStatus,
} from '../api/types'
import { getScenario, isQuizScenario, QUIZ_SCENARIOS, type Scenario } from './scenario'

/** MSW 메모리 DB. 새로고침하면 시드로 돌아간다. */

/** 요약·퀴즈 생성이 끝나기까지 걸리는 시간(목) */
export const GENERATION_MS = 4_000
export const NOTE_BODY_MAX = 20_000
export const DAILY_LIMIT = 20
export const REGEN_LIMIT = 5

interface StoredQuestion extends QuizQuestion {
  correctAnswer: number
  explanation: string
  evidence: string
}

interface StoredQuiz {
  id: number
  noteId: number
  bodyHash: string
  questions: StoredQuestion[]
}

interface StoredNote {
  id: number
  title: string
  body: string
  tags: string[]
  createdAt: string
  updatedAt: string
  summary: { status: SummaryStatus; lines: string[] | null; failReason: FailReason | null; updatedAt: string; startedAt: number }
  currentQuizId: number | null
  quizGen: { status: QuizGenerationStatus; failReason: FailReason | null; startedAt: number }
}

interface DbState {
  notes: Map<number, StoredNote>
  quizzes: Map<number, StoredQuiz>
  attempts: Map<number, Attempt>
  tagNames: Map<string, string> // lower → 표시 이름
  usage: { used: number; regenUsed: number }
  seq: { note: number; quiz: number; attempt: number }
}

let state: DbState
/** 퀴즈 카드 시나리오(quiz-*)를 이미 적용한 시나리오. 시나리오가 바뀌면 한 번 다시 적용한다. */
let appliedScenario: Scenario | null = null
/** 목 생성이 저절로 끝나지 않게 하는 시작 시각(settle 안 함) */
const NEVER = Number.MAX_SAFE_INTEGER

export function now(): number {
  return Date.now()
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/** 다음 태평양 자정(UTC). 목은 단순히 다음 UTC 08:00(겨울 기준)을 쓴다. */
export function nextResetAt(at: number = now()): string {
  const d = new Date(at)
  const reset = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8, 0, 0)
  return iso(reset > at ? reset : reset + 86_400_000)
}

function hash(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return String(h)
}

/** ARCHITECTURE 9-1 PlainText.normalize의 간단한 흉내. */
function normalize(markdown: string): string {
  return markdown
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 목록 미리보기 = normalize(body) 앞 120자 */
export function plainPreview(markdown: string): string {
  return normalize(markdown).slice(0, 120)
}

export function expectedQuestionCount(body: string): number {
  return body.length < 800 ? 3 : 5
}

function sentences(body: string): string[] {
  return normalize(body)
    .split(/(?<=[.다요])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 10)
}

function makeQuestions(body: string, count: number): StoredQuestion[] {
  const src = sentences(body)
  return Array.from({ length: count }, (_, i) => {
    const evidence = src[i % Math.max(1, src.length)] ?? body.slice(0, 40)
    const correctAnswer = i % 4
    const options = ['노트에 없는 설명 A', '노트에 없는 설명 B', '노트에 없는 설명 C']
    options.splice(correctAnswer, 0, evidence.slice(0, 60))
    return {
      index: i,
      question: `노트 내용과 맞는 설명은? (${i + 1})`,
      options,
      correctAnswer,
      explanation: '노트 원문에 그대로 나오는 문장이에요.',
      evidence,
    }
  })
}

function setTags(input: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of input) {
    const name = raw.trim()
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    const display = state.tagNames.get(key) ?? name
    state.tagNames.set(key, display)
    out.push(display)
  }
  return out.sort(byTagName)
}

/** 백엔드와 같은 태그 순서: 소문자 기준 이름순, 같으면 원래 이름(API.md §3·§4 "이름순"). */
function byTagName(a: string, b: string): number {
  const la = a.toLowerCase()
  const lb = b.toLowerCase()
  if (la !== lb) return la < lb ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

function seedNote(title: string, body: string, tags: string[], daysAgo: number, opts: { summary?: 'DONE'; quiz?: boolean; score?: [number, number] } = {}) {
  const id = ++state.seq.note
  const t = now() - daysAgo * 86_400_000
  const note: StoredNote = {
    id,
    title,
    body,
    tags: setTags(tags),
    createdAt: iso(t - 3_600_000),
    updatedAt: iso(t),
    summary: {
      status: 'DONE',
      lines: [
        `${title}의 핵심 개념을 정리한 노트다.`,
        '중요한 동작 순서와 주의할 점을 함께 적었다.',
        '`코드 예시`와 함께 복습하면 좋다.',
      ],
      failReason: null,
      updatedAt: iso(t + 12_000),
      startedAt: 0,
    },
    currentQuizId: null,
    quizGen: { status: 'IDLE', failReason: null, startedAt: 0 },
  }
  state.notes.set(id, note)
  if (opts.quiz) {
    const quiz = createQuiz(note)
    if (opts.score) {
      const [score, total] = opts.score
      const attemptId = ++state.seq.attempt
      state.attempts.set(attemptId, {
        id: attemptId,
        quizId: quiz.id,
        noteId: id,
        score,
        total,
        at: iso(t + 60_000),
        results: quiz.questions.map((q, i) => ({
          index: q.index,
          question: q.question,
          options: q.options,
          myAnswer: i < score ? q.correctAnswer : (q.correctAnswer + 1) % 4,
          correctAnswer: q.correctAnswer,
          correct: i < score,
          explanation: q.explanation,
          evidence: q.evidence,
        })),
      })
    }
  }
  return note
}

function createQuiz(note: StoredNote): StoredQuiz {
  const id = ++state.seq.quiz
  const quiz: StoredQuiz = {
    id,
    noteId: note.id,
    bodyHash: hash(note.body),
    questions: makeQuestions(note.body, expectedQuestionCount(note.body)),
  }
  state.quizzes.set(id, quiz)
  note.currentQuizId = id
  return quiz
}

const LONG_BODY = `# 영속성 컨텍스트

영속성 컨텍스트는 엔티티를 영구 저장하는 환경이다. EntityManager로 엔티티를 저장하거나 조회하면 1차 캐시에 보관한다.

## 1차 캐시

같은 트랜잭션 안에서 같은 id로 조회하면 DB에 가지 않고 1차 캐시에서 돌려준다. 그래서 같은 엔티티는 항상 같은 인스턴스다.

## 변경 감지

트랜잭션 커밋 시점에 스냅샷과 비교해 바뀐 필드만 UPDATE 쿼리를 만든다. 따로 save를 부르지 않아도 된다.

\`\`\`kotlin
@Transactional
fun rename(id: Long, name: String) {
    val member = memberRepository.findById(id).orElseThrow()
    member.name = name // flush 때 UPDATE
}
\`\`\`

| 기능 | 시점 |
|---|---|
| 쓰기 지연 | flush |
| 변경 감지 | commit 직전 flush |

쓰기 지연은 INSERT를 모았다가 flush 때 한 번에 보낸다. 지연 로딩은 프록시로 연관 엔티티를 실제로 쓸 때 조회한다. 준영속 상태가 되면 변경 감지가 동작하지 않는다.

## 엔티티 생명주기

- 비영속: new로 만들었지만 아직 영속성 컨텍스트와 관계가 없는 상태다.
- 영속: persist나 조회로 영속성 컨텍스트가 관리하는 상태다.
- 준영속: detach, clear, close로 영속성 컨텍스트에서 분리된 상태다.
- 삭제: remove로 삭제하기로 한 상태다.

준영속 엔티티를 다시 관리하려면 merge를 쓴다. merge는 새 영속 엔티티를 돌려주므로 반환값을 써야 한다. 긴 URL 예시: https://docs.spring.io/spring-data/jpa/reference/jpa/entity-persistence.html#jpa.entity-persistence.saving-entities`

export function resetDb(): void {
  appliedScenario = null
  state = {
    notes: new Map(),
    quizzes: new Map(),
    attempts: new Map(),
    tagNames: new Map(),
    usage: { used: 12, regenUsed: 2 },
    seq: { note: 0, quiz: 30, attempt: 76 },
  }
  seedNote('낙관적 락과 @Version', '충돌이 드물다고 보고 커밋 시점에 버전을 비교한다. 실패하면 OptimisticLockException이 난다.', ['JPA'], 9, {
    quiz: true,
    score: [2, 3],
  })
  seedNote(
    '트랜잭션 전파 속성 REQUIRED vs REQUIRES_NEW',
    '@Transactional의 propagation 기본값은 REQUIRED다. 이미 트랜잭션이 있으면 참여하고 없으면 새로 만든다. REQUIRES_NEW는 항상 새 트랜잭션을 연다.',
    ['JPA', 'Spring'],
    6,
  )
  seedNote(
    'N+1 문제와 fetch join',
    '연관 엔티티를 지연 로딩으로 조회할 때 목록 1번과 각 항목마다 1번씩 쿼리가 나가는 문제다. 해결은 fetch join 또는 @EntityGraph를 쓴다.',
    ['jpa', 'PostgreSQL'],
    3,
    { quiz: true, score: [3, 3] },
  )
  seedNote('JPA 영속성 컨텍스트와 1차 캐시, 변경 감지(Dirty Checking)가 동작하는 순서 정리', LONG_BODY, ['JPA', 'Spring'], 1, {
    quiz: true,
    score: [4, 5],
  })
}

resetDb()

// ---- 퀴즈 카드 시나리오 ------------------------------------------------

/**
 * quiz-* 시나리오(DESIGN 3.4 9가지 조합)를 모든 노트에 적용한다. 시드 노트 4개 모두 같은 조합이 된다.
 * - quiz 없음: 현재 퀴즈와 시도 기록을 지운다(한 번도 성공한 적 없는 노트와 같게)
 * - 있음(오래됨): 퀴즈의 본문 해시를 바꿔 stale=true(다시 만들면 풀린다)
 * - FAILED는 AI_INVALID_OUTPUT, LIMITED는 AI_LIMIT_REACHED. 막힘 여부는 usage()가 시나리오로 정한다.
 */
function syncScenario(): void {
  const scenario = getScenario()
  if (scenario === appliedScenario) return
  appliedScenario = scenario
  if (!isQuizScenario(scenario)) return
  const { quiz, gen } = QUIZ_SCENARIOS[scenario]
  for (const note of state.notes.values()) {
    if (quiz === 'none') {
      note.currentQuizId = null
      for (const [aid, a] of state.attempts) if (a.noteId === note.id) state.attempts.delete(aid)
    } else {
      const current = note.currentQuizId ? state.quizzes.get(note.currentQuizId) : undefined
      const q = current ?? createQuiz(note)
      q.bodyHash = quiz === 'stale' ? 'old-body' : hash(note.body)
    }
    note.quizGen = {
      status: gen,
      failReason: gen === 'FAILED' ? 'AI_INVALID_OUTPUT' : gen === 'LIMITED' ? 'AI_LIMIT_REACHED' : null,
      startedAt: gen === 'GENERATING' ? NEVER : 0,
    }
  }
}

// ---- 비동기 생성 흉내 ----------------------------------------------------

/** 시간이 지난 생성 작업을 시나리오에 맞춰 끝낸다. 읽기 전에 부른다. */
function settle(note: StoredNote): void {
  const t = now()
  const scenario = getScenario()
  if (note.summary.status === 'PENDING' && t - note.summary.startedAt >= GENERATION_MS) {
    if (scenario === 'limited') {
      note.summary = { ...note.summary, status: 'LIMITED', lines: null, failReason: 'AI_LIMIT_REACHED', updatedAt: iso(t) }
    } else if (scenario === 'failed') {
      note.summary = { ...note.summary, status: 'FAILED', lines: null, failReason: 'AI_TEMPORARY', updatedAt: iso(t) }
    } else {
      state.usage.used++
      const first = plainPreview(note.body).slice(0, 60)
      note.summary = {
        ...note.summary,
        status: 'DONE',
        lines: [`${first}…`, '핵심 용어와 동작 순서를 정리했다.', '예시 코드로 개념을 확인한다.'],
        failReason: null,
        updatedAt: iso(t),
      }
    }
  }
  if (note.quizGen.status === 'GENERATING' && t - note.quizGen.startedAt >= GENERATION_MS) {
    if (scenario === 'limited') {
      note.quizGen = { status: 'LIMITED', failReason: 'AI_LIMIT_REACHED', startedAt: 0 }
    } else if (scenario === 'failed') {
      note.quizGen = { status: 'FAILED', failReason: 'AI_INVALID_OUTPUT', startedAt: 0 }
    } else {
      state.usage.used++
      createQuiz(note)
      note.quizGen = { status: 'IDLE', failReason: null, startedAt: 0 }
    }
  }
}

function startSummary(note: StoredNote): void {
  note.summary = { status: 'PENDING', lines: null, failReason: null, updatedAt: iso(now()), startedAt: now() }
}

// ---- 조회 ---------------------------------------------------------------

function isStale(note: StoredNote, quiz: StoredQuiz): boolean {
  return getScenario() === 'stale' || quiz.bodyHash !== hash(note.body)
}

function lastAttemptOf(noteId: number): Attempt | null {
  let last: Attempt | null = null
  for (const a of state.attempts.values()) {
    if (a.noteId === noteId && (!last || a.at > last.at || (a.at === last.at && a.id > last.id))) last = a
  }
  return last
}

export function findNote(id: number): StoredNote | undefined {
  syncScenario()
  const note = state.notes.get(id)
  if (note) settle(note)
  return note
}

export function toDetail(note: StoredNote, summaryRegenerated = false): NoteDetail {
  const quiz = note.currentQuizId ? state.quizzes.get(note.currentQuizId) : undefined
  const last = lastAttemptOf(note.id)
  return {
    id: note.id,
    title: note.title,
    body: note.body,
    tags: note.tags,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    summary: {
      status: note.summary.status,
      lines: note.summary.lines,
      failReason: note.summary.failReason,
      updatedAt: note.summary.updatedAt,
    },
    quiz: quiz ? { id: quiz.id, stale: isStale(note, quiz), questionCount: quiz.questions.length } : null,
    quizGeneration: {
      status: note.quizGen.status,
      failReason: note.quizGen.failReason,
      expectedQuestionCount: expectedQuestionCount(note.body),
    },
    lastAttempt: last ? { id: last.id, score: last.score, total: last.total, at: last.at } : null,
    summaryRegenerated,
  }
}

export function listNotes(tag: string | null): NoteListItem[] {
  syncScenario()
  const key = tag?.toLowerCase()
  return [...state.notes.values()]
    .map((n) => (settle(n), n))
    .filter((n) => !key || n.tags.some((t) => t.toLowerCase() === key))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.id - a.id))
    .map((n) => {
      const last = lastAttemptOf(n.id)
      return {
        id: n.id,
        title: n.title,
        tags: n.tags,
        preview: plainPreview(n.body),
        updatedAt: n.updatedAt,
        summaryStatus: n.summary.status,
        lastScore: last ? { score: last.score, total: last.total } : null,
      }
    })
}

export function listTags(): { name: string; noteCount: number }[] {
  const counts = new Map<string, number>()
  for (const n of state.notes.values()) for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts.entries()]
    .map(([name, noteCount]) => ({ name, noteCount }))
    .sort((a, b) => byTagName(a.name, b.name))
}

export function usage(): AiUsage {
  const scenario = getScenario()
  const limited = scenario === 'limited'
  const used = limited ? DAILY_LIMIT : state.usage.used
  const daily = limited || used >= DAILY_LIMIT
  // 구글 429는 그 모델을 쓰는 기능만 막는다(API.md §7).
  const summaryBlocked = daily || scenario === 'summary-blocked'
  const quizBlocked =
    daily || scenario === 'quiz-blocked' || (isQuizScenario(scenario) && QUIZ_SCENARIOS[scenario].quizBlocked === true)
  return {
    used,
    limit: DAILY_LIMIT,
    regenUsed: state.usage.regenUsed,
    regenLimit: REGEN_LIMIT,
    resetAt: nextResetAt(),
    blocked: summaryBlocked && quizBlocked,
    summaryBlocked,
    quizBlocked,
    blockedReason: daily ? 'DAILY' : summaryBlocked || quizBlocked ? 'PROVIDER' : null,
  }
}

// ---- 변경 ---------------------------------------------------------------

export function createNote(input: { title: string; body: string; tags: string[] }): StoredNote {
  const id = ++state.seq.note
  const t = iso(now())
  const note: StoredNote = {
    id,
    title: input.title.trim(),
    body: input.body,
    tags: setTags(input.tags),
    createdAt: t,
    updatedAt: t,
    summary: { status: 'PENDING', lines: null, failReason: null, updatedAt: t, startedAt: now() },
    currentQuizId: null,
    quizGen: { status: 'IDLE', failReason: null, startedAt: 0 },
  }
  state.notes.set(id, note)
  return note
}

/** 본문이 바뀌었으면 true(요약 재생성 시작). */
export function updateNote(note: StoredNote, input: { title: string; body: string; tags: string[] }): boolean {
  const bodyChanged = note.body !== input.body
  note.title = input.title.trim()
  note.body = input.body
  note.tags = setTags(input.tags)
  note.updatedAt = iso(now())
  if (bodyChanged) startSummary(note)
  return bodyChanged
}

export function deleteNote(id: number): boolean {
  if (!state.notes.delete(id)) return false
  for (const [qid, q] of state.quizzes) if (q.noteId === id) state.quizzes.delete(qid)
  for (const [aid, a] of state.attempts) if (a.noteId === id) state.attempts.delete(aid)
  return true
}

export type AiReject = { reason: 'DAILY' | 'REGEN' | 'PROVIDER'; resetAt: string }

function checkAvailable(feature: 'summary' | 'quiz', countsAsRegen: boolean): AiReject | null {
  const u = usage()
  const featureBlocked = feature === 'summary' ? u.summaryBlocked : u.quizBlocked
  if (featureBlocked) return { reason: u.blockedReason ?? 'DAILY', resetAt: u.resetAt }
  if (countsAsRegen && state.usage.regenUsed >= REGEN_LIMIT) return { reason: 'REGEN', resetAt: u.resetAt }
  return null
}

export function regenerateSummary(note: StoredNote): AiReject | null {
  if (note.summary.status === 'PENDING') return null
  const reject = checkAvailable('summary', true)
  if (reject) return reject
  state.usage.regenUsed++
  startSummary(note)
  return null
}

/** 새 생성을 시작했으면 started=true(202). */
export function requestQuiz(note: StoredNote, regenerate: boolean): { started: boolean; reject: AiReject | null } {
  if (note.quizGen.status === 'GENERATING') return { started: false, reject: null }
  if (!regenerate && note.currentQuizId) return { started: false, reject: null }
  const reject = checkAvailable('quiz', regenerate)
  if (reject) return { started: false, reject }
  if (regenerate) state.usage.regenUsed++
  note.quizGen = { status: 'GENERATING', failReason: null, startedAt: now() }
  return { started: true, reject: null }
}

export function quizView(note: StoredNote) {
  const quiz = note.currentQuizId ? state.quizzes.get(note.currentQuizId) : undefined
  return {
    noteId: note.id,
    quiz: quiz
      ? {
          id: quiz.id,
          stale: isStale(note, quiz),
          questions: quiz.questions.map(({ index, question, options }) => ({ index, question, options })),
        }
      : null,
    quizGeneration: {
      status: note.quizGen.status,
      failReason: note.quizGen.failReason,
      expectedQuestionCount: expectedQuestionCount(note.body),
    },
  }
}

export function findQuiz(id: number): StoredQuiz | undefined {
  return state.quizzes.get(id)
}

export function submitAttempt(quiz: StoredQuiz, answers: number[]): Attempt {
  const id = ++state.seq.attempt
  const results = quiz.questions.map((q, i) => ({
    index: q.index,
    question: q.question,
    options: q.options,
    myAnswer: answers[i],
    correctAnswer: q.correctAnswer,
    correct: answers[i] === q.correctAnswer,
    explanation: q.explanation,
    evidence: q.evidence,
  }))
  const attempt: Attempt = {
    id,
    quizId: quiz.id,
    noteId: quiz.noteId,
    score: results.filter((r) => r.correct).length,
    total: results.length,
    at: iso(now()),
    results,
  }
  state.attempts.set(id, attempt)
  return attempt
}

export function findAttempt(id: number): Attempt | undefined {
  return state.attempts.get(id)
}
