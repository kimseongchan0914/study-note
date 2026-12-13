import { describe, expect, it } from 'vitest'
import type { NoteDetail } from '../api/types'
import { summaryLimitText } from './aiUsage'
import { NOTE_POLL_MS, isSummaryRebuildingAfterEdit, notePollInterval, regenRemaining } from './summary'

type DetailOverrides = Partial<Omit<NoteDetail, 'summary' | 'quizGeneration'>> & {
  summary?: Partial<NoteDetail['summary']>
  quizGeneration?: Partial<NoteDetail['quizGeneration']>
}

function detail(over: DetailOverrides = {}): NoteDetail {
  const { summary, quizGeneration, ...rest } = over
  return {
    id: 1,
    title: 't',
    body: 'b',
    tags: [],
    createdAt: '2026-12-07T08:00:00Z',
    updatedAt: '2026-12-07T08:00:00Z',
    summary: { status: 'DONE', lines: ['a'], failReason: null, updatedAt: '2026-12-07T08:00:12Z', ...summary },
    quiz: null,
    quizGeneration: { status: 'IDLE', failReason: null, expectedQuestionCount: 3, ...quizGeneration },
    lastAttempt: null,
    summaryRegenerated: false,
    ...rest,
  }
}

describe('상세 폴링 간격(DESIGN 3.4, API.md §3)', () => {
  it('요약 PENDING이면 3초', () => {
    expect(NOTE_POLL_MS).toBe(3000)
    expect(notePollInterval(detail({ summary: { status: 'PENDING', lines: null } }))).toBe(3000)
  })
  it('퀴즈 GENERATING이면 3초', () => {
    expect(notePollInterval(detail({ quizGeneration: { status: 'GENERATING' } }))).toBe(3000)
  })
  it('둘 다 아니면(DONE·FAILED·LIMITED × IDLE·FAILED·LIMITED) false', () => {
    for (const s of ['DONE', 'FAILED', 'LIMITED'] as const) {
      for (const q of ['IDLE', 'FAILED', 'LIMITED'] as const) {
        expect(notePollInterval(detail({ summary: { status: s }, quizGeneration: { status: q } }))).toBe(false)
      }
    }
  })
  it('데이터가 없으면(첫 로딩·오류) false', () => {
    expect(notePollInterval(undefined)).toBe(false)
  })
  it('요청이 실패하면(status error) 이전 PENDING·GENERATING 값이 남아 있어도 false', () => {
    const pending = detail({ summary: { status: 'PENDING', lines: null }, quizGeneration: { status: 'GENERATING' } })
    expect(notePollInterval(pending, 'error')).toBe(false)
    expect(notePollInterval(pending, 'success')).toBe(3000)
  })
})

describe('수정 후 요약 오래됨(다시 만드는 중) 판단', () => {
  const edited = { createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-07T08:00:00Z' }
  it('본문 수정으로 PENDING이 됨(요약 시각 ≈ 수정 시각)', () => {
    expect(isSummaryRebuildingAfterEdit(detail({ ...edited, summary: { status: 'PENDING', updatedAt: '2026-12-07T08:00:00.004Z' } }))).toBe(true)
  })
  it('새 노트(생성 = 수정 시각)는 해당 없음', () => {
    expect(isSummaryRebuildingAfterEdit(detail({ summary: { status: 'PENDING', updatedAt: '2026-12-07T08:00:00Z' } }))).toBe(false)
  })
  it('"다시 생성"으로 PENDING(요약 시각이 수정보다 한참 뒤)은 해당 없음', () => {
    expect(isSummaryRebuildingAfterEdit(detail({ ...edited, summary: { status: 'PENDING', updatedAt: '2026-12-07T09:00:00Z' } }))).toBe(false)
  })
  it('PENDING이 아니면 해당 없음', () => {
    expect(isSummaryRebuildingAfterEdit(detail({ ...edited, summary: { status: 'DONE', updatedAt: '2026-12-07T08:00:00Z' } }))).toBe(false)
  })
})

describe('남은 다시 만들기·요약 한도 문구', () => {
  it('regenLimit - regenUsed, 음수는 0', () => {
    expect(regenRemaining({ regenUsed: 2, regenLimit: 5 })).toBe(3)
    expect(regenRemaining({ regenUsed: 7, regenLimit: 5 })).toBe(0)
  })
  it('요약 한도 문구: resetAt 한국 시간, 모르면 시각만 뺌', () => {
    expect(summaryLimitText('2026-12-08T08:00:00Z')).toBe('오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')
    expect(summaryLimitText('2026-07-08T07:00:00Z')).toContain('오후 4시에')
    expect(summaryLimitText(null)).toBe('오늘 요약에 쓸 AI 사용량을 다 썼어요.')
  })
})
