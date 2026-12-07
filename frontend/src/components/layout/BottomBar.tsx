import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** 하단 고정 바 72px + 안전 영역(DESIGN 5장). 버튼 1~2개, 각 48px. */
export function BottomBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('fixed inset-x-0 bottom-0 z-30 border-t border-border bg-bg pb-[env(safe-area-inset-bottom)]', className)}>
      <div className="mx-auto flex h-bottombar max-w-narrow items-center gap-2 px-4 [&>*]:flex-1">{children}</div>
    </div>
  )
}
