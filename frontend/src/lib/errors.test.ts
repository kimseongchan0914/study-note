import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client'
import type { ApiErrorCode, ApiErrorMeta } from '../api/types'
import { aiLimitMessage, describeError, failReasonMessage, FALLBACK_MESSAGE } from './errors'

const RESET = '2026-12-08T08:00:00Z' // 한국 시간 오후 5시

function err(code: ApiErrorCode | 'NETWORK', status: number, meta: ApiErrorMeta | null = null, fields: Record<string, string> | null = null) {
  return new ApiError({ status, code, message: 'server message', meta, fields })
}

describe('aiLimitMessage — 요청 시점 429 문구는 기능 기준(DESIGN v0.9)', () => {
  it.each(['DAILY', 'PROVIDER'])('요약 %s: "오늘 요약에 쓸 AI 사용량을 다 썼어요. {시각}에 다시 쓸 수 있어요."', (reason) => {
    expect(aiLimitMessage('summary', reason, RESET)).toBe('오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')
  })

  it.each(['DAILY', 'PROVIDER'])('퀴즈 %s: "오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. {시각}에 다시 쓸 수 있어요."', (reason) => {
    expect(aiLimitMessage('quiz', reason, RESET)).toBe('오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')
  })

  it.each(['summary', 'quiz'] as const)('%s REGEN은 기능과 상관없이 그대로', (feature) => {
    expect(aiLimitMessage(feature, 'REGEN', RESET)).toBe('오늘 다시 만들기를 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')
  })
})

describe('describeError — DESIGN.md 4장 문구', () => {
  it('AI_LIMIT_REACHED DAILY', () => {
    expect(describeError(err('AI_LIMIT_REACHED', 429, { reason: 'DAILY', resetAt: RESET }))).toEqual({
      message: '오늘 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.',
      action: null,
      fields: null,
    })
  })

  it('AI_LIMIT_REACHED PROVIDER는 DAILY와 같은 문구', () => {
    expect(describeError(err('AI_LIMIT_REACHED', 429, { reason: 'PROVIDER', resetAt: RESET })).message).toBe(
      '오늘 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.',
    )
  })

  it('AI_LIMIT_REACHED REGEN', () => {
    expect(describeError(err('AI_LIMIT_REACHED', 429, { reason: 'REGEN', resetAt: RESET })).message).toBe(
      '오늘 다시 만들기를 다 썼어요. 오후 5시에 다시 쓸 수 있어요.',
    )
  })

  it('서머타임 기간 resetAt(UTC 07:00)은 오후 4시', () => {
    expect(aiLimitMessage('summary', 'DAILY', '2026-07-01T07:00:00Z')).toBe(
      '오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 4시에 다시 쓸 수 있어요.',
    )
  })

  it('resetAt이 없거나 잘못되면 시각 문장을 뺀다(시각을 지어내지 않음)', () => {
    expect(describeError(err('AI_LIMIT_REACHED', 429, { reason: 'DAILY' })).message).toBe('오늘 AI 사용량을 다 썼어요.')
    expect(aiLimitMessage('quiz', 'REGEN', 'not-a-date')).toBe('오늘 다시 만들기를 다 썼어요.')
    expect(aiLimitMessage('quiz', 'DAILY', undefined)).toBe('오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요.')
  })

  it('NOTE_TOO_LONG은 지금 글자 수를 천 단위 쉼표로', () => {
    expect(describeError(err('NOTE_TOO_LONG', 400, { length: 20512, max: 20000 })).message).toBe(
      '20,000자까지 쓸 수 있어요. (지금 20,512자)',
    )
  })

  it('NOTE_TOO_LONG meta가 없으면 기본 최대값만', () => {
    expect(describeError(err('NOTE_TOO_LONG', 400)).message).toBe('20,000자까지 쓸 수 있어요.')
  })

  it('VALIDATION은 한 줄 문구 없이 fields를 돌려준다', () => {
    expect(describeError(err('VALIDATION', 400, null, { title: '필수 항목' }))).toEqual({
      message: null,
      action: null,
      fields: { title: '필수 항목' },
    })
    expect(describeError(err('VALIDATION', 400)).fields).toEqual({})
  })

  it('UNAUTHENTICATED', () => {
    expect(describeError(err('UNAUTHENTICATED', 401))).toMatchObject({ message: '다시 로그인해 주세요', action: 'login' })
  })

  it('INVALID_CREDENTIALS는 남은 시도 횟수', () => {
    expect(describeError(err('INVALID_CREDENTIALS', 401, { remainingAttempts: 3 })).message).toBe(
      '아이디 또는 비밀번호가 맞지 않아요 (남은 시도 3회)',
    )
    expect(describeError(err('INVALID_CREDENTIALS', 401, { remainingAttempts: 0 })).message).toBe(
      '아이디 또는 비밀번호가 맞지 않아요 (남은 시도 0회)',
    )
    expect(describeError(err('INVALID_CREDENTIALS', 401)).message).toBe('아이디 또는 비밀번호가 맞지 않아요')
  })

  it('TOO_MANY_ATTEMPTS는 분 단위 올림(최소 1분)', () => {
    expect(describeError(err('TOO_MANY_ATTEMPTS', 429, { retryAfterSeconds: 900 })).message).toBe('15분 뒤에 다시 시도해 주세요')
    expect(describeError(err('TOO_MANY_ATTEMPTS', 429, { retryAfterSeconds: 61 })).message).toBe('2분 뒤에 다시 시도해 주세요')
    expect(describeError(err('TOO_MANY_ATTEMPTS', 429, { retryAfterSeconds: 5 })).message).toBe('1분 뒤에 다시 시도해 주세요')
  })

  it('NOT_FOUND', () => {
    expect(describeError(err('NOT_FOUND', 404))).toMatchObject({
      message: '노트를 찾을 수 없어요. 삭제됐을 수 있어요.',
      action: 'toList',
    })
  })

  it('CSRF_INVALID', () => {
    expect(describeError(err('CSRF_INVALID', 403))).toMatchObject({ message: '페이지를 새로고침해 주세요.', action: 'reload' })
  })

  it.each(['INTERNAL', 'FORBIDDEN', 'QUIZ_NOT_READY', 'NETWORK'] as const)('%s는 "그 밖" 문구', (code) => {
    expect(describeError(err(code, 500))).toEqual({ message: FALLBACK_MESSAGE, action: 'retry', fields: null })
  })

  it('ApiError가 아니면 "그 밖" 문구', () => {
    expect(describeError(new Error('boom')).message).toBe(FALLBACK_MESSAGE)
    expect(describeError(undefined).message).toBe(FALLBACK_MESSAGE)
  })

  it('서버 message를 화면에 그대로 쓰지 않는다', () => {
    expect(describeError(err('INTERNAL', 500)).message).not.toContain('server message')
  })
})

describe('failReasonMessage', () => {
  it('AI_INVALID_OUTPUT → 다시 생성', () => {
    expect(failReasonMessage('AI_INVALID_OUTPUT')).toEqual({ message: 'AI가 노트에 맞는 결과를 만들지 못했어요.', action: 'regenerate' })
  })
  it('AI_TEMPORARY → 다시 시도', () => {
    expect(failReasonMessage('AI_TEMPORARY')).toEqual({
      message: 'AI가 잠시 응답하지 않아요. 잠시 후 다시 시도해 주세요.',
      action: 'retry',
    })
  })
  it('AI_CONFIG_ERROR → 버튼 없음', () => {
    expect(failReasonMessage('AI_CONFIG_ERROR')).toEqual({ message: 'AI 설정에 문제가 있어요.', action: null })
  })
  it('AI_LIMIT_REACHED는 resetAt 시각을 쓴다', () => {
    expect(failReasonMessage('AI_LIMIT_REACHED', RESET).message).toBe('오늘 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')
  })
  it('null이면 "그 밖"', () => {
    expect(failReasonMessage(null).message).toBe(FALLBACK_MESSAGE)
  })
})

describe('API.md §1 v1.1 추가 코드', () => {
  it.each(['METHOD_NOT_ALLOWED', 'UNSUPPORTED_MEDIA_TYPE'] as const)('%s는 일반 오류 문구 + 다시 시도', (code) => {
    const status = code === 'METHOD_NOT_ALLOWED' ? 405 : 415
    expect(describeError(new ApiError({ status, code, message: 'x' }))).toEqual({
      message: '문제가 생겼어요. 다시 시도해 주세요.',
      action: 'retry',
      fields: null,
    })
  })
})
