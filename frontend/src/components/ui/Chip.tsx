import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn'

interface FilterChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string
  count?: number
  selected?: boolean
}

/** 필터용 태그 칩(선택/비선택). 선택은 채움 스타일. */
export function Chip({ label, count, selected = false, className, type = 'button', ...rest }: FilterChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-small transition-colors',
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
        'inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-border bg-bg pl-3 text-small',
        className,
      )}
    >
      <span className="truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${label} 태그 삭제`}
        className="grid h-7 w-7 place-items-center rounded-full text-text-muted hover:text-text"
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
