import { useEffect, useState } from 'react'
import { cn } from '../../lib/cn'

/** DESIGN 4장: 300ms 안에 끝나는 요청엔 보이지 않게 300ms 뒤부터 표시한다. */
export const SKELETON_DELAY_MS = 300

function useDelayedVisible(delayMs: number): boolean {
  const [visible, setVisible] = useState(delayMs <= 0)
  useEffect(() => {
    if (delayMs <= 0) return
    const t = window.setTimeout(() => setVisible(true), delayMs)
    return () => window.clearTimeout(t)
  }, [delayMs])
  return visible
}

const pulse = 'animate-pulse bg-surface motion-reduce:animate-none'

interface SkeletonProps {
  variant?: 'line' | 'card'
  /** line 개수 */
  lines?: number
  delayMs?: number
  className?: string
  label?: string
}

export function Skeleton({ variant = 'line', lines = 1, delayMs = SKELETON_DELAY_MS, className, label = '불러오는 중' }: SkeletonProps) {
  const visible = useDelayedVisible(delayMs)
  if (!visible) return null

  if (variant === 'card') {
    return (
      <div role="status" aria-label={label} className={cn('rounded-card border border-border p-4', className)}>
        <div className={cn('h-5 w-3/4 rounded-md', pulse)} />
        <div className={cn('mt-3 h-3 w-full rounded-md', pulse)} />
        <div className={cn('mt-2 h-3 w-5/6 rounded-md', pulse)} />
        <div className={cn('mt-4 h-3 w-1/3 rounded-md', pulse)} />
      </div>
    )
  }
  return (
    <div role="status" aria-label={label} className={cn('space-y-2.5', className)}>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className={cn('h-3 rounded-md', pulse, i === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  )
}
