import { describe, expect, it } from 'vitest'
import type { AiUsage } from '../api/types'
import { limitBannerText, partialLimitText } from './aiUsage'

const base: AiUsage = {
  used: 12,
  limit: 20,
  regenUsed: 2,
  regenLimit: 5,
  resetAt: '2026-12-08T08:00:00Z',
  blocked: false,
  summaryBlocked: false,
  quizBlocked: false,
  blockedReason: null,
}

describe('AI 사용량 문구(DESIGN 3.2·4장)', () => {
  it('한도 배너: resetAt을 한국 시간으로, 서머타임 기간은 오후 4시', () => {
    expect(limitBannerText('2026-12-08T08:00:00Z')).toBe(
      '오늘 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요. 노트 쓰기와 퀴즈 풀기는 계속 돼요.',
    )
    expect(limitBannerText('2026-07-08T07:00:00Z')).toContain('오후 4시에')
  })
  it('한도 배너: 시각을 모르면 시각 부분만 뺀다', () => {
    expect(limitBannerText(null)).toBe('오늘 AI 사용량을 다 썼어요. 노트 쓰기와 퀴즈 풀기는 계속 돼요.')
    expect(limitBannerText('not-a-date')).toBe('오늘 AI 사용량을 다 썼어요. 노트 쓰기와 퀴즈 풀기는 계속 돼요.')
  })
  it('한쪽만 막힘 줄: 퀴즈만·요약만, 평소·둘 다는 null(숫자 없음)', () => {
    expect(partialLimitText(base)).toBeNull()
    expect(partialLimitText({ ...base, quizBlocked: true })).toBe(
      '오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.',
    )
    expect(partialLimitText({ ...base, summaryBlocked: true })).toBe(
      '오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.',
    )
    expect(partialLimitText({ ...base, summaryBlocked: true, quizBlocked: true })).toBeNull()
    expect(partialLimitText({ ...base, blocked: true, summaryBlocked: true, quizBlocked: true })).toBeNull()
    expect(partialLimitText({ ...base, quizBlocked: true, resetAt: '' })).toBe('오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요.')
  })
})
