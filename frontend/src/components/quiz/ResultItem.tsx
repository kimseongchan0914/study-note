import type { AttemptResultItem } from '../../api/types'
import { cn } from '../../lib/cn'
import { Markdown } from '../markdown/LazyMarkdown'
import { Badge } from '../ui'

const OPTION_MARKS = ['①', '②', '③', '④']

/**
 * 결과 문항 카드(DESIGN 3.6, 7장 ResultItem 맞음/틀림). 전부 펼침.
 * 번호·맞음/틀림 배지 → 질문 → 내 답(틀렸으면 오류 톤 ✕) → 정답(성공 톤 ✓) → 해설 → 노트 근거.
 * 색만으로 구분하지 않고 아이콘과 "내 답"/"정답" 글자를 함께 쓴다.
 */
export function ResultItem({ item }: { item: AttemptResultItem }) {
  const n = item.index + 1
  return (
    <li>
      <article className="rounded-card border border-border p-4" aria-label={`${n}번 문항 ${item.correct ? '맞음' : '틀림'}`}>
        <div className="flex items-center gap-2">
          <span className="text-small font-semibold">{n}번</span>
          <Badge tone={item.correct ? 'success' : 'danger'}>{item.correct ? '맞음' : '틀림'}</Badge>
        </div>
        <Markdown className="mt-2 text-heading" skeletonLines={1}>
          {item.question}
        </Markdown>

        <dl className="mt-3 space-y-2">
          {item.correct ? (
            <AnswerRow label="내 답 · 정답" tone="success" option={item.myAnswer} text={item.options[item.myAnswer]} />
          ) : (
            <>
              <AnswerRow label="내 답" tone="danger" option={item.myAnswer} text={item.options[item.myAnswer]} />
              <AnswerRow label="정답" tone="success" option={item.correctAnswer} text={item.options[item.correctAnswer]} />
            </>
          )}
        </dl>

        <section className="mt-4">
          <h3 className="text-small font-semibold">해설</h3>
          <Markdown className="mt-1 text-small" skeletonLines={2}>
            {item.explanation}
          </Markdown>
        </section>

        <section className="mt-3">
          <h3 className="text-small font-semibold">노트 근거</h3>
          <blockquote className="mt-1 whitespace-pre-wrap border-l-4 border-border pl-3 text-small text-text-muted [overflow-wrap:anywhere]">
            {item.evidence}
          </blockquote>
        </section>
      </article>
    </li>
  )
}

function AnswerRow({
  label,
  tone,
  option,
  text,
}: {
  label: string
  tone: 'success' | 'danger'
  option: number
  text: string | undefined
}) {
  return (
    <div
      className={cn('rounded-control p-3 text-small', tone === 'success' ? 'bg-success-soft' : 'bg-danger-soft')}
    >
      <dt className={cn('flex items-center gap-1 font-semibold', tone === 'success' ? 'text-success' : 'text-danger')}>
        <span aria-hidden="true">{tone === 'success' ? '✓' : '✕'}</span>
        {label}
      </dt>
      <dd className="mt-1 flex items-start gap-1.5 text-body text-text [overflow-wrap:anywhere]">
        <span aria-hidden="true" className="shrink-0">
          {OPTION_MARKS[option] ?? ''}
        </span>
        <Markdown className="min-w-0 flex-1 [&_p]:m-0" skeletonLines={1}>
          {text ?? ''}
        </Markdown>
      </dd>
    </div>
  )
}
