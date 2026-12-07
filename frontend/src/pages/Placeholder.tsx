import type { ReactNode } from 'react'

/** P1 뼈대용 자리 표시. 각 화면 이슈에서 실제 내용으로 바꾼다. */
export function Placeholder({ title, issue, children }: { title: string; issue: string; children?: ReactNode }) {
  return (
    <section className="rounded-card border border-dashed border-border p-4 text-small text-text-muted">
      <h2 className="text-heading text-text">{title}</h2>
      <p className="mt-1">이 화면은 {issue}에서 만듭니다.</p>
      {children}
    </section>
  )
}
