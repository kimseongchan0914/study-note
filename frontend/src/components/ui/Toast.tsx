import { useEffect } from 'react'
import { cn } from '../../lib/cn'

export const TOAST_MS = 4_000

interface ToastProps {
  message: string
  tone?: 'success' | 'error'
  onClose: () => void
  className?: string
}

/** DESIGN 4장·7장: 화면 아래, 4초 뒤 자동으로 닫힌다. 저장·삭제 성공과 일시 오류에만 쓴다. */
export function Toast({ message, tone = 'success', onClose, className }: ToastProps) {
  useEffect(() => {
    const t = window.setTimeout(onClose, TOAST_MS)
    return () => window.clearTimeout(t)
  }, [message, onClose])

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'fixed inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[400px] rounded-control px-4 py-3 text-small text-white shadow-float pc:bottom-8',
        tone === 'success' ? 'bg-text' : 'bg-danger',
        className,
      )}
    >
      {message}
    </div>
  )
}
