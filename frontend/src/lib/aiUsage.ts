import type { AiUsage } from '../api/types'
import { formatResetTime } from './time'

/** 4장 한도 배너 문구. 시각을 모르면 시각 부분만 뺀다. */
export function limitBannerText(resetAt: string | null | undefined): string {
  const time = formatResetTime(resetAt)
  const head = time ? `오늘 AI 사용량을 다 썼어요. ${time}에 다시 쓸 수 있어요.` : '오늘 AI 사용량을 다 썼어요.'
  return `${head} 노트 쓰기와 퀴즈 풀기는 계속 돼요.`
}

/** 사용량 한 줄. 한쪽 기능만 막혔으면 그 기능이 언제 풀리는지 덧붙인다(DESIGN 3.2). */
export function usageLineText(u: AiUsage): string {
  const base = `오늘 AI ${u.used}/${u.limit}회`
  const time = formatResetTime(u.resetAt)
  if (u.quizBlocked && !u.summaryBlocked) return time ? `${base} · 퀴즈 만들기는 ${time}부터` : `${base} · 퀴즈 만들기는 잠시 막혔어요`
  if (u.summaryBlocked && !u.quizBlocked) return time ? `${base} · 요약은 ${time}부터` : `${base} · 요약은 잠시 막혔어요`
  return base
}
