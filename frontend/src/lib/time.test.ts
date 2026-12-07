import { describe, expect, it } from 'vitest'
import { formatDate, formatRelativeDate, formatResetTime, isPast } from './time'

describe('formatResetTime', () => {
  it('UTC 08:00 → 오후 5시(태평양 표준시 자정)', () => {
    expect(formatResetTime('2026-12-08T08:00:00Z')).toBe('오후 5시')
  })
  it('UTC 07:00 → 오후 4시(서머타임)', () => {
    expect(formatResetTime('2026-07-02T07:00:00Z')).toBe('오후 4시')
  })
  it('분이 있으면 분까지', () => {
    expect(formatResetTime('2026-12-08T07:30:00Z')).toBe('오후 4시 30분')
  })
  it('자정·정오 경계', () => {
    expect(formatResetTime('2026-12-07T15:00:00Z')).toBe('오전 12시') // KST 00:00
    expect(formatResetTime('2026-12-07T03:00:00Z')).toBe('오후 12시') // KST 12:00
    expect(formatResetTime('2026-12-07T02:59:00Z')).toBe('오전 11시 59분')
  })
  it('없거나 잘못된 값은 null', () => {
    expect(formatResetTime(null)).toBeNull()
    expect(formatResetTime('')).toBeNull()
    expect(formatResetTime('nope')).toBeNull()
  })
})

describe('formatRelativeDate (한국 날짜 기준)', () => {
  const now = new Date('2026-12-07T03:00:00Z') // KST 12월 7일 12:00
  it('같은 날은 오늘', () => {
    expect(formatRelativeDate('2026-12-06T15:00:00Z', now)).toBe('오늘') // KST 12/7 00:00
  })
  it('UTC로는 같은 날이어도 한국 날짜가 어제면 어제', () => {
    expect(formatRelativeDate('2026-12-06T14:59:59Z', now)).toBe('어제') // KST 12/6 23:59
  })
  it('N일 전(7일까지)', () => {
    expect(formatRelativeDate('2026-12-04T03:00:00Z', now)).toBe('3일 전')
    expect(formatRelativeDate('2026-11-30T03:00:00Z', now)).toBe('7일 전')
  })
  it('7일 넘으면 날짜', () => {
    expect(formatRelativeDate('2026-11-29T03:00:00Z', now)).toBe('11월 29일')
  })
  it('다른 해면 연도까지', () => {
    expect(formatDate('2025-12-01T03:00:00Z', now)).toBe('2025년 12월 1일')
  })
  it('미래 시각(서버 시계 차이)은 오늘', () => {
    expect(formatRelativeDate('2026-12-07T04:00:00Z', now)).toBe('오늘')
  })
  it('잘못된 값은 빈 문자열', () => {
    expect(formatRelativeDate('x', now)).toBe('')
  })
})

describe('isPast', () => {
  const now = new Date('2026-12-08T08:00:00Z')
  it('지났거나 같으면 true', () => {
    expect(isPast('2026-12-08T08:00:00Z', now)).toBe(true)
    expect(isPast('2026-12-08T07:59:59Z', now)).toBe(true)
  })
  it('아직이면 false, 값이 없으면 false', () => {
    expect(isPast('2026-12-08T08:00:01Z', now)).toBe(false)
    expect(isPast(null, now)).toBe(false)
  })
})
