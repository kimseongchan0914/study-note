import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { queries } from '../../api/queries'
import { cn } from '../../lib/cn'
import { limitBannerText, partialLimitText } from '../../lib/aiUsage'
import { Banner } from '../ui'

const MAX_TIMER_MS = 24 * 60 * 60 * 1000

/**
 * 목록 위 AI 한도 안내(GET /api/ai/usage, DESIGN v0.5). 사용량 숫자(used/limit)는 보이지 않는다.
 * - blocked(요약·퀴즈 둘 다 막힘): 경고 톤 한도 배너
 * - 한쪽만 막힘: 배너 대신 경고 색 작은 줄 + 풀리는 시각
 * - 그 밖·불러오기 실패·로딩 중: 아무것도 보이지 않는다(목록 사용을 막지 않음).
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

  const partial = partialLimitText(data)
  if (!partial) return null
  return (
    <p role="status" className={cn('text-caption text-warning', className)}>
      {partial}
    </p>
  )
}
