import type { AiUsage } from '../api/types'
import { formatResetTime } from './time'

/**
 * AI 사용량 문구(DESIGN v0.5 3.2·4장). 하루 한도는 실제 호출 수(재시도 포함)로 세므로
 * used·limit 숫자는 화면에 쓰지 않는다. 평소에는 아무것도 보이지 않고, 막혔을 때만 문구와 풀리는 시각을 보인다.
 */

function withResetTime(head: string, resetAt: string | null | undefined): string {
  const time = formatResetTime(resetAt)
  return time ? `${head} ${time}에 다시 쓸 수 있어요.` : head
}

/** 둘 다 막힘(blocked): 목록 위 경고 배너. 시각을 모르면 시각 부분만 뺀다. */
export function limitBannerText(resetAt: string | null | undefined): string {
  return `${withResetTime('오늘 AI 사용량을 다 썼어요.', resetAt)} 노트 쓰기와 퀴즈 풀기는 계속 돼요.`
}

/** 한쪽만 막힘: 목록 위 경고 색 작은 줄. 막힌 게 없거나 둘 다 막혔으면(배너가 대신) null. */
export function partialLimitText(u: AiUsage): string | null {
  const both = u.blocked || (u.summaryBlocked && u.quizBlocked)
  if (both) return null
  if (u.quizBlocked) return quizUsageLimitText(u.resetAt)
  if (u.summaryBlocked) return summaryLimitText(u.resetAt)
  return null
}

/**
 * 한도 문구는 기능 기준으로 통일한다(DESIGN v0.9). 둘 다 막힘(목록 배너)만 기능 없이 "오늘 AI 사용량을…".
 * 시각을 모르면(usage를 못 읽음) 시각 부분만 뺀다.
 */

/** 요약 한도 문구: 목록의 "요약만 막힘" 줄, 상세 요약 카드 LIMITED, "다시 생성" 요청 시점 429(DAILY·PROVIDER). */
export function summaryLimitText(resetAt: string | null | undefined): string {
  return withResetTime('오늘 요약에 쓸 AI 사용량을 다 썼어요.', resetAt)
}

/** 퀴즈 한도 문구: 목록의 "퀴즈만 막힘" 줄, 상세 퀴즈 카드 LIMITED, 퀴즈 요청 시점 429(DAILY·PROVIDER). */
export function quizUsageLimitText(resetAt: string | null | undefined): string {
  return withResetTime('오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요.', resetAt)
}
