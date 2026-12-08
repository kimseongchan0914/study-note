import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'
import { Spinner } from './Spinner'

/** danger는 테두리형(화면 안 위험 버튼), danger-solid는 채운 위험 버튼(위험 확인 모달의 확인, Chloe 확정) */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid'
export type ButtonSize = 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  /** md 44px(기본 터치 영역), lg 48px(퀴즈 보기·하단 바) — DESIGN 5장 */
  size?: ButtonSize
  block?: boolean
  /** 스피너 + 글자 유지, 폭 고정, 누를 수 없음(DESIGN 7장) */
  loading?: boolean
}

const variantClass: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover active:bg-primary-hover',
  secondary: 'border border-border bg-bg text-text hover:border-text-subtle active:bg-surface',
  ghost: 'px-2 text-primary hover:bg-primary-soft active:bg-primary-soft',
  danger: 'border border-danger/40 bg-bg text-danger hover:bg-danger-soft active:bg-danger-soft',
  'danger-solid': 'bg-danger text-white hover:bg-danger/90 active:bg-danger/90',
}

const sizeClass: Record<ButtonSize, string> = {
  md: 'h-touch px-4 text-small font-semibold',
  lg: 'h-tap px-4 text-body font-semibold',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', block, loading, disabled, className, children, type = 'button', ...rest },
  ref,
) {
  const isDisabled = disabled || loading
  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-control transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-40',
        variantClass[variant],
        sizeClass[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  )
})
