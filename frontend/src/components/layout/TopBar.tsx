import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

interface TopBarProps {
  /** 왼쪽 아이콘 버튼(뒤로, 닫기 등). 없으면 title이 왼쪽 정렬 앱 이름처럼 보인다. */
  left?: ReactNode
  title?: ReactNode
  /** 가운데 정렬 제목(작성/수정, 퀴즈 진행) */
  centerTitle?: boolean
  right?: ReactNode
  className?: string
}

/** 상단 바 56px(DESIGN 5장). 화면 위에 붙어 있고 아래 테두리만 있다. */
export function TopBar({ left, title, centerTitle, right, className }: TopBarProps) {
  return (
    <header className={cn('sticky top-0 z-30 h-topbar border-b border-border bg-bg', className)}>
      <div className="mx-auto flex h-full max-w-detail items-center gap-2 pl-4 pr-2 pc:px-6">
        {left && <div className="-ml-3 flex shrink-0 items-center">{left}</div>}
        <div
          className={cn(
            'min-w-0 flex-1 truncate',
            centerTitle ? 'text-center text-body font-semibold' : 'text-heading font-bold',
          )}
        >
          {title}
        </div>
        {right && <div className="flex shrink-0 items-center gap-1">{right}</div>}
      </div>
    </header>
  )
}

interface IconButtonProps {
  label: string
  onClick?: () => void
  children: ReactNode
  className?: string
}

/** 44px 아이콘 버튼. 아이콘 버튼에는 aria-label 필수(DESIGN 9장). */
export function IconButton({ label, onClick, children, className }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        'grid h-touch w-touch place-items-center rounded-control text-xl text-text-muted hover:bg-surface hover:text-text',
        className,
      )}
    >
      <span aria-hidden="true">{children}</span>
    </button>
  )
}
