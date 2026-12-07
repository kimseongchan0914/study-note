import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export type BannerTone = 'info' | 'warning' | 'danger'

interface BannerProps {
  tone?: BannerTone
  children: ReactNode
  /** 있으면 오른쪽에 닫기(×) 버튼 */
  onClose?: () => void
  /** 상태 변화 알림(aria-live="polite") */
  live?: boolean
  className?: string
}

const toneClass: Record<BannerTone, string> = {
  info: 'bg-info-soft text-text',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
}

const icon: Record<BannerTone, string> = { info: 'ⓘ', warning: '⚠', danger: '!' }

export function Banner({ tone = 'info', children, onClose, live, className }: BannerProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      aria-live={live ? 'polite' : undefined}
      className={cn('flex items-start gap-2 rounded-control p-3 text-small', toneClass[tone], className)}
    >
      <span aria-hidden="true" className="shrink-0">
        {icon[tone]}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="-my-2 -mr-2 grid h-touch w-touch shrink-0 place-items-center rounded-control"
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  )
}
