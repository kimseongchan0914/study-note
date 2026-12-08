import { forwardRef, useId, type InputHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string
  /** 오류 문구. 있으면 danger 테두리 + 아래 문구(DESIGN 7장 Input) */
  error?: string | null
  className?: string
}

/**
 * 라벨 + 입력 48px(DESIGN 7장 Input, 시안 label.f/.input).
 * 글자 16px(iOS 확대 방지), 포커스 primary 테두리 + primary-soft 3px 링.
 */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, error, className, ...rest },
  ref,
) {
  const id = useId()
  const errorId = `${id}-error`
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-small font-semibold">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={cn(
          'h-tap w-full rounded-control border border-border bg-bg px-3 text-body text-text outline-none',
          'placeholder:text-text-subtle focus:border-primary focus:shadow-[0_0_0_3px_theme(colors.primary.soft)]',
          'disabled:cursor-not-allowed disabled:opacity-40',
          error && 'border-danger focus:border-danger focus-visible:ring-danger',
        )}
        {...rest}
      />
      {error && (
        <p id={errorId} className="mt-1 text-small text-danger">
          {error}
        </p>
      )}
    </div>
  )
})
