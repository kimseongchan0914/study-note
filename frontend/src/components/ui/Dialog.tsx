import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'

interface DialogProps {
  open: boolean
  title: string
  description?: ReactNode
  confirmLabel: string
  cancelLabel?: string
  /** danger면 확인 버튼이 채운 위험 버튼(삭제 등) */
  tone?: 'default' | 'danger'
  confirmLoading?: boolean
  onConfirm: () => void
  onClose: () => void
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * 확인 모달(DESIGN 7장). 열리면 포커스를 안에 가두고 Esc로 닫으며, 닫히면 연 요소로 포커스를 돌려준다.
 * 휴대폰은 아래에서 올라오는 시트, PC(768px~)는 가운데 카드.
 */
export function Dialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = '취소',
  tone = 'default',
  confirmLoading,
  onConfirm,
  onClose,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descId = useId()
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    cancelRef.current?.focus()

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = prevOverflow
      opener?.focus?.()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-text/45 tablet:items-center tablet:p-4">
      <div className="absolute inset-0" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className="relative w-full rounded-t-2xl bg-bg px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-6 shadow-float tablet:max-w-[400px] tablet:rounded-card tablet:p-6"
      >
        <h2 id={titleId} className="text-heading">
          {title}
        </h2>
        {description && (
          <div id={descId} className="mt-2 text-small text-text-muted">
            {description}
          </div>
        )}
        <div className="mt-5 flex gap-2">
          <Button ref={cancelRef} variant="secondary" size="lg" className="flex-1" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            // 위험 확인은 채운 danger 버튼(DESIGN 7장 Modal, Chloe 확정: 배경 danger + 흰 글자).
            // primary에 bg-danger를 덧붙이면 CSS 순서상 bg-primary가 이겨 파랗게 보였으므로 변형으로 둔다.
            variant={tone === 'danger' ? 'danger-solid' : 'primary'}
            size="lg"
            className="flex-1"
            loading={confirmLoading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
