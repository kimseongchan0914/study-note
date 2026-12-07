import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export type PageWidth = 'content' | 'detail' | 'narrow'

const widthClass: Record<PageWidth, string> = {
  content: 'max-w-content', // 목록·작성 720px
  detail: 'max-w-detail', // 상세 720 + 32 + 320
  narrow: 'max-w-narrow', // 퀴즈·결과 640px
}

interface PageProps {
  width?: PageWidth
  /** 하단 고정 바가 있는 화면은 본문 아래 여백 96px(DESIGN 5장) */
  withBottomBar?: boolean
  className?: string
  children: ReactNode
}

/** 본문 컨테이너. 휴대폰 좌우 16px, 768px 이상은 가운데 정렬 최대 폭. */
export function Page({ width = 'content', withBottomBar, className, children }: PageProps) {
  return (
    <main
      className={cn(
        'mx-auto w-full min-w-0 px-4 pt-4 tablet:pt-6',
        widthClass[width],
        withBottomBar ? 'pb-bottom-gap' : 'pb-12',
        className,
      )}
    >
      {children}
    </main>
  )
}
