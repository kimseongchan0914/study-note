import { isApiError } from '../api/client'
import type { FailReason } from '../api/types'
import { quizUsageLimitText, summaryLimitText } from './aiUsage'
import { formatResetTime } from './time'

/**
 * 오류 code → 화면 문구(DESIGN.md 4장 표, 3.1 로그인). 문구는 DESIGN.md 그대로 쓴다.
 * action은 화면이 붙일 버튼 종류다(버튼 글자는 각 화면에서).
 */
export type ErrorAction = 'retry' | 'regenerate' | 'reload' | 'toList' | 'login' | null

export interface ErrorDescription {
  /** 화면에 보일 한 줄. VALIDATION은 필드 아래 개별 문구를 쓰므로 null. */
  message: string | null
  action: ErrorAction
  /** VALIDATION일 때 서버가 준 필드별 문구 */
  fields: Record<string, string> | null
}

export const FALLBACK_MESSAGE = '문제가 생겼어요. 다시 시도해 주세요.'
export const NOTE_BODY_MAX = 20_000

const numberFormat = new Intl.NumberFormat('ko-KR')

function withResetTime(head: string, resetAt: unknown): string {
  const time = typeof resetAt === 'string' ? formatResetTime(resetAt) : null
  return time ? `${head} ${time}에 다시 쓸 수 있어요.` : head
}

/** 429를 받은 기능. DAILY·PROVIDER 문구를 기능 기준으로 나눈다(DESIGN v0.9). */
export type AiFeature = 'summary' | 'quiz'

/**
 * 요청 시점 429 AI_LIMIT_REACHED 문구. reason REGEN은 공통, DAILY·PROVIDER는 기능별 문구(aiUsage.ts)를 쓴다.
 */
export function aiLimitMessage(feature: AiFeature, reason: unknown, resetAt: unknown): string {
  if (reason === 'REGEN') return genericAiLimitMessage(reason, resetAt)
  const at = typeof resetAt === 'string' ? resetAt : null
  return feature === 'summary' ? summaryLimitText(at) : quizUsageLimitText(at)
}

/** 기능을 모르는 곳(describeError·생성 도중 실패)의 DAILY·PROVIDER 문구 */
function genericAiLimitMessage(reason: unknown, resetAt: unknown): string {
  return reason === 'REGEN'
    ? withResetTime('오늘 다시 만들기를 다 썼어요.', resetAt)
    : withResetTime('오늘 AI 사용량을 다 썼어요.', resetAt)
}

/** 생성 도중 실패(failReason) 문구. AI_LIMIT_REACHED는 usage.resetAt을 함께 넘긴다. */
export function failReasonMessage(
  reason: FailReason | null | undefined,
  resetAt?: string | null,
): { message: string; action: ErrorAction } {
  switch (reason) {
    case 'AI_LIMIT_REACHED':
      return { message: genericAiLimitMessage('DAILY', resetAt), action: null }
    case 'AI_INVALID_OUTPUT':
      return { message: 'AI가 노트에 맞는 결과를 만들지 못했어요.', action: 'regenerate' }
    case 'AI_TEMPORARY':
      return { message: 'AI가 잠시 응답하지 않아요. 잠시 후 다시 시도해 주세요.', action: 'retry' }
    case 'AI_CONFIG_ERROR':
      return { message: 'AI 설정에 문제가 있어요.', action: null }
    default:
      return { message: FALLBACK_MESSAGE, action: 'retry' }
  }
}

/** 퀴즈 제출 409 QUIZ_NOT_READY(READY가 아닌 퀴즈 id, API.md §6) */
export const QUIZ_NOT_READY_MESSAGE = '이 퀴즈는 지금 제출할 수 없어요. 노트에서 퀴즈를 다시 열어 주세요.'
/** 퀴즈 제출 400 VALIDATION(답 개수·범위, API.md §6) */
export const ATTEMPT_INVALID_MESSAGE = '답을 다시 확인해 주세요. 모든 문항에 답을 골라야 제출할 수 있어요.'

/**
 * 퀴즈 제출(POST /api/quizzes/{quizId}/attempts) 실패 문구. 409·400은 퀴즈 전용 문구,
 * 그 밖은 describeError(DESIGN 4장). 고른 답은 화면이 그대로 둔다.
 */
export function attemptErrorMessage(error: unknown): string {
  if (isApiError(error) && error.code === 'QUIZ_NOT_READY') return QUIZ_NOT_READY_MESSAGE
  if (isApiError(error) && error.code === 'VALIDATION') return ATTEMPT_INVALID_MESSAGE
  return describeError(error).message ?? FALLBACK_MESSAGE
}

/** 어떤 오류든 화면 문구로 바꾼다. ApiError가 아니면 "그 밖" 문구. */
export function describeError(error: unknown): ErrorDescription {
  if (!isApiError(error)) return { message: FALLBACK_MESSAGE, action: 'retry', fields: null }
  const meta = error.meta ?? {}

  switch (error.code) {
    case 'AI_LIMIT_REACHED':
      return { message: genericAiLimitMessage(meta.reason, meta.resetAt), action: null, fields: null }
    case 'VALIDATION':
      return { message: null, action: null, fields: error.fields ?? {} }
    case 'NOTE_TOO_LONG': {
      const max = typeof meta.max === 'number' ? meta.max : NOTE_BODY_MAX
      const head = `${numberFormat.format(max)}자까지 쓸 수 있어요.`
      const message =
        typeof meta.length === 'number' ? `${head} (지금 ${numberFormat.format(meta.length)}자)` : head
      return { message, action: null, fields: null }
    }
    case 'UNAUTHENTICATED':
      return { message: '다시 로그인해 주세요', action: 'login', fields: null }
    case 'INVALID_CREDENTIALS': {
      const left = meta.remainingAttempts
      const message =
        typeof left === 'number'
          ? `아이디 또는 비밀번호가 맞지 않아요 (남은 시도 ${left}회)`
          : '아이디 또는 비밀번호가 맞지 않아요'
      return { message, action: null, fields: null }
    }
    case 'TOO_MANY_ATTEMPTS': {
      const sec = typeof meta.retryAfterSeconds === 'number' ? meta.retryAfterSeconds : 60
      const minutes = Math.max(1, Math.ceil(sec / 60))
      return { message: `${minutes}분 뒤에 다시 시도해 주세요`, action: null, fields: null }
    }
    case 'NOT_FOUND':
      return { message: '노트를 찾을 수 없어요. 삭제됐을 수 있어요.', action: 'toList', fields: null }
    case 'CSRF_INVALID':
      return { message: '페이지를 새로고침해 주세요.', action: 'reload', fields: null }
    case 'FORBIDDEN':
    case 'METHOD_NOT_ALLOWED':
    case 'UNSUPPORTED_MEDIA_TYPE':
    case 'QUIZ_NOT_READY':
    case 'INTERNAL':
    case 'NETWORK':
    default:
      // DESIGN 4장 "그 밖"
      return { message: FALLBACK_MESSAGE, action: 'retry', fields: null }
  }
}
