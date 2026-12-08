import { Link } from 'react-router-dom'
import type { NoteListItem } from '../../api/types'
import { formatRelativeDate } from '../../lib/time'
import { preloadMarkdown } from '../markdown/loadMarkdown'
import { Badge } from '../ui'

/** 목록 카드(DESIGN 3.2): 제목 2줄, 미리보기 2줄, 태그, 수정일, 최근 점수 배지(있을 때만). */
export function NoteCard({ note, now }: { note: NoteListItem; now?: Date }) {
  const score = note.lastScore
  return (
    <Link
      to={`/notes/${note.id}`}
      // 상세로 갈 것 같으면 마크다운 렌더러 청크를 미리 받는다(여러 번 불러도 한 번만 받음).
      onMouseEnter={preloadMarkdown}
      onTouchStart={preloadMarkdown}
      onFocus={preloadMarkdown}
      className="block rounded-card border border-border bg-bg p-4 transition-colors hover:border-text-subtle"
    >
      <article>
        <div className="flex items-start gap-2">
          <h2 className="line-clamp-2 min-w-0 flex-1 text-heading">{note.title}</h2>
          {score && (
            <Badge tone={score.score === score.total ? 'success' : 'primary'} className="mt-0.5 shrink-0">
              <span className="sr-only">최근 점수 </span>
              {score.score}/{score.total}
            </Badge>
          )}
        </div>
        {note.preview && <p className="mt-1 line-clamp-2 text-small text-text-muted">{note.preview}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-text-muted">
          {note.tags.length > 0 && (
            <ul className="flex min-w-0 flex-wrap gap-1" aria-label="태그">
              {note.tags.map((t) => (
                <li key={t}>
                  <Badge>{t}</Badge>
                </li>
              ))}
            </ul>
          )}
          <time dateTime={note.updatedAt} className="ml-auto shrink-0">
            {formatRelativeDate(note.updatedAt, now)}
          </time>
        </div>
      </article>
    </Link>
  )
}
