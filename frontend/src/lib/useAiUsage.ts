import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { queries } from '../api/queries'

const MAX_TIMER_MS = 24 * 60 * 60 * 1000

/**
 * GET /api/ai/usage. 막힌 기능이 있는 채로 화면을 열어 두면 resetAt에 한 번 다시 읽는다(DESIGN 3.4).
 * 목록 한도 안내와 상세 요약 카드가 같이 쓴다.
 */
export function useAiUsage() {
  const query = useQuery(queries.aiUsage())
  const { data, refetch } = query
  const anyBlocked = !!data && (data.blocked || data.summaryBlocked || data.quizBlocked)
  const resetAt = data?.resetAt

  useEffect(() => {
    if (!anyBlocked || !resetAt) return
    const wait = new Date(resetAt).getTime() - Date.now()
    if (!Number.isFinite(wait) || wait < 0 || wait > MAX_TIMER_MS) return
    const t = window.setTimeout(() => void refetch(), wait + 1_000)
    return () => window.clearTimeout(t)
  }, [anyBlocked, resetAt, refetch])

  return query
}
