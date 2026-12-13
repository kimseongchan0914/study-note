import { describe, expect, it } from 'vitest'
import type { QuizView } from '../api/types'
import {
  isQuizUnblocked,
  quizPlayGeneratingText,
  quizPollInterval,
  quizGeneratingText,
  quizLimitText,
  quizRegeneratingText,
  quizUnblockedText,
} from './quiz'

describe('퀴즈 카드 문구(DESIGN 3.4)', () => {
  it('생성 중: 처음은 "{n}문항을 만들고 있어요 (최대 30초)", 다시 만들기는 "새 {n}문항 퀴즈…"', () => {
    expect(quizGeneratingText(3)).toBe('3문항을 만들고 있어요 (최대 30초)')
    expect(quizRegeneratingText(5)).toBe('새 5문항 퀴즈를 만들고 있어요. 지금 퀴즈는 계속 풀 수 있어요.')
  })

  it('한도 막힘: quiz가 없으면 "퀴즈를", 있으면 "새 퀴즈를" + resetAt 한국 시간', () => {
    expect(quizLimitText(false, '2026-12-08T08:00:00Z')).toBe('오늘 AI 사용량을 다 썼어요. 오후 5시에 퀴즈를 만들 수 있어요.')
    expect(quizLimitText(true, '2026-12-08T08:00:00Z')).toBe('오늘 AI 사용량을 다 썼어요. 오후 5시에 새 퀴즈를 만들 수 있어요.')
  })

  it('서머타임 기간 resetAt(태평양 자정 = UTC 07:00)은 오후 4시', () => {
    expect(quizLimitText(true, '2026-07-08T07:00:00Z')).toContain('오후 4시에 새 퀴즈를')
  })

  it('resetAt을 모르거나 잘못된 값이면 시각 부분만 뺀다', () => {
    expect(quizLimitText(false, undefined)).toBe('오늘 AI 사용량을 다 썼어요.')
    expect(quizLimitText(true, 'not-a-date')).toBe('오늘 AI 사용량을 다 썼어요.')
  })

  it('한도 풀림 문구', () => {
    expect(quizUnblockedText(false)).toBe('이제 퀴즈를 만들 수 있어요')
    expect(quizUnblockedText(true)).toBe('이제 새 퀴즈를 만들 수 있어요')
  })
})

describe('퀴즈 한도 풀림 판단', () => {
  const future = new Date(Date.now() + 3_600_000).toISOString()
  const past = new Date(Date.now() - 1_000).toISOString()
  it('usage를 못 읽었으면 막힌 것으로 본다', () => {
    expect(isQuizUnblocked(undefined)).toBe(false)
  })
  it('quizBlocked false면 풀림', () => {
    expect(isQuizUnblocked({ quizBlocked: false, resetAt: future })).toBe(true)
  })
  it('quizBlocked true라도 resetAt이 지났으면 풀림, 아직이면 막힘', () => {
    expect(isQuizUnblocked({ quizBlocked: true, resetAt: past })).toBe(true)
    expect(isQuizUnblocked({ quizBlocked: true, resetAt: future })).toBe(false)
  })
})

describe('퀴즈 화면 폴링(API.md §6)', () => {
  const view = (status: QuizView['quizGeneration']['status']): QuizView => ({
    noteId: 1,
    quiz: null,
    quizGeneration: { status, failReason: null, expectedQuestionCount: 3 },
  })
  it('GENERATING이면 3초, 아니면 false', () => {
    expect(quizPollInterval(view('GENERATING'))).toBe(3000)
    for (const s of ['IDLE', 'FAILED', 'LIMITED'] as const) expect(quizPollInterval(view(s))).toBe(false)
  })
  it('데이터가 없거나 요청이 실패하면 false', () => {
    expect(quizPollInterval(undefined)).toBe(false)
    expect(quizPollInterval(view('GENERATING'), 'error')).toBe(false)
  })
  it('생성 중 문구', () => {
    expect(quizPlayGeneratingText(3)).toBe('3문항을 만들고 있어요')
  })
})
