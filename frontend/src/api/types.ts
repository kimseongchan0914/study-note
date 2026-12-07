/**
 * docs/API.md v1.1 타입. 필드 이름은 API.md가 정본이다.
 * 시간 필드는 모두 UTC ISO 8601 문자열이다(화면 표시는 lib/time.ts).
 */

export type IsoDateTime = string

// §1 오류
export type ApiErrorCode =
  | 'VALIDATION'
  | 'NOTE_TOO_LONG'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'TOO_MANY_ATTEMPTS'
  | 'CSRF_INVALID'
  | 'FORBIDDEN'
  | 'METHOD_NOT_ALLOWED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'NOT_FOUND'
  | 'QUIZ_NOT_READY'
  | 'AI_LIMIT_REACHED'
  | 'INTERNAL'

export type AiLimitReason = 'DAILY' | 'REGEN' | 'PROVIDER'

export interface ApiErrorMeta {
  length?: number
  max?: number
  remainingAttempts?: number
  retryAfterSeconds?: number
  reason?: AiLimitReason
  resetAt?: IsoDateTime
  [key: string]: unknown
}

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode
    message: string
    fields: Record<string, string> | null
    meta: ApiErrorMeta | null
  }
}

export type FailReason =
  | 'AI_LIMIT_REACHED'
  | 'AI_CONFIG_ERROR'
  | 'AI_TEMPORARY'
  | 'AI_INVALID_OUTPUT'

// §2 로그인
export interface LoginRequest {
  username: string
  password: string
}
export interface Me {
  username: string
}

// §3 노트
export type SummaryStatus = 'PENDING' | 'DONE' | 'FAILED' | 'LIMITED'
export type QuizGenerationStatus = 'IDLE' | 'GENERATING' | 'FAILED' | 'LIMITED'

export interface Score {
  score: number
  total: number
}

export interface NoteListItem {
  id: number
  title: string
  tags: string[]
  preview: string
  updatedAt: IsoDateTime
  summaryStatus: SummaryStatus
  lastScore: Score | null
}

export interface Page<T> {
  items: T[]
  page: number
  size: number
  totalItems: number
  hasNext: boolean
}

export type NoteListResponse = Page<NoteListItem>

export interface NoteListParams {
  tag?: string
  page?: number
  size?: number
}

export interface NoteInput {
  title: string
  body: string
  tags: string[]
}

export interface Summary {
  status: SummaryStatus
  /** DONE일 때만 값이 있다. 각 줄은 마크다운일 수 있다. */
  lines: string[] | null
  failReason: FailReason | null
  updatedAt: IsoDateTime
}

export interface QuizRef {
  id: number
  stale: boolean
  questionCount: number
}

export interface QuizGeneration {
  status: QuizGenerationStatus
  failReason: FailReason | null
  /** 새로 만들면 나올 문항 수(3 또는 5) */
  expectedQuestionCount: number
}

export interface LastAttempt {
  id: number
  score: number
  total: number
  at: IsoDateTime
}

export interface NoteDetail {
  id: number
  title: string
  body: string
  tags: string[]
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
  summary: Summary
  quiz: QuizRef | null
  quizGeneration: QuizGeneration
  lastAttempt: LastAttempt | null
  /** 저장(POST/PUT) 응답에서만 의미. GET은 항상 false. */
  summaryRegenerated: boolean
}

// §4 태그
export interface TagItem {
  name: string
  noteCount: number
}
export interface TagListResponse {
  items: TagItem[]
}

// §5 요약
export interface SummaryRegenerateResponse {
  status: 'PENDING'
}

// §6 퀴즈
export interface QuizRequest {
  regenerate: boolean
}

export interface QuizQuestion {
  index: number
  question: string
  options: string[]
}

export interface QuizView {
  noteId: number
  quiz: {
    id: number
    stale: boolean
    questions: QuizQuestion[]
  } | null
  quizGeneration: QuizGeneration
}

export interface AttemptRequest {
  /** 문항 순서대로 고른 보기 번호 0~3 */
  answers: number[]
}

export interface AttemptResultItem {
  index: number
  question: string
  options: string[]
  myAnswer: number
  correctAnswer: number
  correct: boolean
  explanation: string
  evidence: string
}

export interface Attempt {
  id: number
  quizId: number
  noteId: number
  score: number
  total: number
  at: IsoDateTime
  results: AttemptResultItem[]
}

// §7 AI 사용량
export interface AiUsage {
  used: number
  limit: number
  regenUsed: number
  regenLimit: number
  resetAt: IsoDateTime
  blocked: boolean
  summaryBlocked: boolean
  quizBlocked: boolean
  blockedReason: 'DAILY' | 'PROVIDER' | null
}
