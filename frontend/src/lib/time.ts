/**
 * 시간 표시. 서버 시간은 UTC ISO 8601, 화면은 한국 시간(Asia/Seoul)으로 보여 준다(API.md §0).
 */
export const DISPLAY_TIME_ZONE = 'Asia/Seoul'

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: DISPLAY_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
})

interface KstParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

function toDate(input: string | Date): Date | null {
  const d = typeof input === 'string' ? new Date(input) : input
  return Number.isNaN(d.getTime()) ? null : d
}

export function kstParts(input: string | Date): KstParts | null {
  const d = toDate(input)
  if (!d) return null
  const map: Record<string, number> = {}
  for (const p of partsFormatter.formatToParts(d)) {
    if (p.type !== 'literal') map[p.type] = Number(p.value)
  }
  return { year: map.year, month: map.month, day: map.day, hour: map.hour % 24, minute: map.minute }
}

/**
 * AI 한도 풀리는 시각(`resetAt`)을 "오후 5시"처럼 보여 준다. 분이 있으면 "오후 4시 30분".
 * 태평양 자정 기준이라 보통 오후 5시, 서머타임 기간에는 오후 4시다. 문구에 시각을 고정하지 않는다.
 * 잘못된 값이면 null.
 */
export function formatResetTime(resetAt: string | Date | null | undefined): string | null {
  if (!resetAt) return null
  const p = kstParts(resetAt)
  if (!p) return null
  const period = p.hour < 12 ? '오전' : '오후'
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12
  return p.minute === 0 ? `${period} ${h12}시` : `${period} ${h12}시 ${p.minute}분`
}

/** 한국 날짜 기준 일 수 차이(a - b). */
function kstDayDiff(a: KstParts, b: KstParts): number {
  const ua = Date.UTC(a.year, a.month - 1, a.day)
  const ub = Date.UTC(b.year, b.month - 1, b.day)
  return Math.round((ua - ub) / 86_400_000)
}

/** "12월 1일", 올해가 아니면 "2025년 12월 1일". */
export function formatDate(input: string | Date, now: Date = new Date()): string {
  const p = kstParts(input)
  const n = kstParts(now)
  if (!p || !n) return ''
  return p.year === n.year ? `${p.month}월 ${p.day}일` : `${p.year}년 ${p.month}월 ${p.day}일`
}

/**
 * 목록 수정일(DESIGN 3.2): 오늘, 어제, N일 전(7일까지), 그보다 오래되면 날짜.
 * 날짜 경계는 한국 시간 자정이다.
 */
export function formatRelativeDate(input: string | Date, now: Date = new Date()): string {
  const p = kstParts(input)
  const n = kstParts(now)
  if (!p || !n) return ''
  const diff = kstDayDiff(n, p)
  if (diff <= 0) return '오늘'
  if (diff === 1) return '어제'
  if (diff <= 7) return `${diff}일 전`
  return formatDate(input, now)
}

/** resetAt이 지났는지(화면을 열어 둔 채 한도가 풀렸는지 판단용, DESIGN 3.4). */
export function isPast(input: string | Date | null | undefined, now: Date = new Date()): boolean {
  if (!input) return false
  const d = toDate(input)
  return d ? d.getTime() <= now.getTime() : false
}
