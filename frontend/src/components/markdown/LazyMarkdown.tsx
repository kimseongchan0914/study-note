import { lazy, Suspense } from 'react'
import { Skeleton } from '../ui'
import { loadMarkdown } from './loadMarkdown'

const MarkdownImpl = lazy(() => loadMarkdown().then((m) => ({ default: m.Markdown })))

interface LazyMarkdownProps {
  children: string
  className?: string
  /** 청크를 받는 동안 보일 줄 스켈레톤 수 */
  skeletonLines?: number
  /** 인라인 요소만(퀴즈 보기). 받는 동안은 원문 글자를 그대로 보인다. */
  inline?: boolean
}

/**
 * 화면에서 쓰는 마크다운 컴포넌트. 렌더러는 따로 나눈 청크라 처음 그릴 때 받는 동안 본문 자리에 줄 스켈레톤을 둔다.
 * 렌더러 규칙(플러그인 순서·sanitize·링크·스크롤)은 ./Markdown.tsx에 있다.
 */
export function Markdown({ children, className, skeletonLines = 6, inline }: LazyMarkdownProps) {
  if (inline) {
    return (
      <Suspense fallback={<span className={className}>{children}</span>}>
        <MarkdownImpl className={className} inline>
          {children}
        </MarkdownImpl>
      </Suspense>
    )
  }
  return (
    <Suspense fallback={<Skeleton lines={skeletonLines} label="본문 불러오는 중" className={className} />}>
      <MarkdownImpl className={className}>{children}</MarkdownImpl>
    </Suspense>
  )
}
