import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn'

interface FilterChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string
  count?: number
  selected?: boolean
}

/**
 * 보이는 크기(32px 칩, 시안)는 두고 누르는 영역만 44px(DESIGN 5장 터치 최소)로 넓힌다.
 * 칩 줄·태그 상자는 줄 간격을 12px 이상 두어 넓힌 영역이 옆 줄과 겹치지 않게 한다(#21 P8).
 */
const HIT_AREA_44 =
  "before:absolute before:left-1/2 before:top-1/2 before:h-touch before:min-w-touch before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-['']"

/** 필터용 태그 칩(선택/비선택). 선택은 채움 스타일. */
export function Chip({ label, count, selected = false, className, type = 'button', ...rest }: FilterChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        'relative inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-small transition-colors',
        HIT_AREA_44,
        selected
          ? 'border-primary bg-primary-soft font-semibold text-primary'
          : 'border-border bg-bg text-text hover:border-text-subtle',
        className,
      )}
      {...rest}
    >
      {label}
      {count !== undefined && (
        <span className={cn('text-caption', selected ? 'text-primary' : 'text-text-muted')}>{count}</span>
      )}
    </button>
  )
}

interface InputChipProps {
  label: string
  onRemove: () => void
  className?: string
}

/** 입력용 태그 칩(× 포함). */
export function InputChip({ label, onRemove, className }: InputChipProps) {
  return (
    <span
      className={cn(
        'inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-border bg-bg pl-3 text-small',
        className,
      )}
    >
      <span className="truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${label} 태그 삭제`}
        className={cn('relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-text-muted hover:text-text', HIT_AREA_44)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </span>
  )
}

/** 노트 카드 등에 쓰는 작은 배지. */
export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: 'neutral' | 'primary' | 'success' | 'danger' | 'warning'
  children: ReactNode
  className?: string
}) {
  const toneClass = {
    neutral: 'bg-surface text-text-muted',
    primary: 'bg-primary-soft text-primary',
    success: 'bg-success-soft text-success',
    danger: 'bg-danger-soft text-danger',
    warning: 'bg-warning-soft text-warning',
  }[tone]
  return (
    <span
      className={cn('inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2 text-caption', toneClass, className)}
    >
      {children}
    </span>
  )
}
