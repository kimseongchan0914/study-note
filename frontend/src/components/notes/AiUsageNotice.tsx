import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { queries } from '../../api/queries'
import { cn } from '../../lib/cn'
import { limitBannerText, usageLineText } from '../../lib/aiUsage'
import { Banner } from '../ui'

const MAX_TIMER_MS = 24 * 60 * 60 * 1000

/**
 * 목록 위 AI 사용량(GET /api/ai/usage).
 * - blocked(요약·퀴즈 둘 다 막힘): 사용량 줄 대신 경고 톤 한도 배너
 * - 한쪽만 막힘: 사용량 줄을 경고 색으로 + 풀리는 시각
 * - 그 밖: 작은 사용량 줄. 불러오기 실패·로딩 중에는 아무것도 보이지 않는다(목록 사용을 막지 않음).
 * 막힌 채로 화면을 열어 두면 resetAt에 한 번 다시 읽는다.
 */
export function AiUsageNotice({ className }: { className?: string }) {
  const { data, refetch } = useQuery(queries.aiUsage())
  const anyBlocked = !!data && (data.blocked || data.summaryBlocked || data.quizBlocked)
  const resetAt = data?.resetAt

  useEffect(() => {
    if (!anyBlocked || !resetAt) return
    const wait = new Date(resetAt).getTime() - Date.now()
    if (!Number.isFinite(wait) || wait < 0 || wait > MAX_TIMER_MS) return
    const t = window.setTimeout(() => void refetch(), wait + 1_000)
    return () => window.clearTimeout(t)
  }, [anyBlocked, resetAt, refetch])

  if (!data) return null

  if (data.blocked || (data.summaryBlocked && data.quizBlocked)) {
    return (
      <Banner tone="warning" className={className}>
        {limitBannerText(data.resetAt)}
      </Banner>
    )
  }

  const partial = data.summaryBlocked || data.quizBlocked
  return (
    <p className={cn('text-caption', partial ? 'text-warning' : 'text-text-muted', className)}>{usageLineText(data)}</p>
  )
}
