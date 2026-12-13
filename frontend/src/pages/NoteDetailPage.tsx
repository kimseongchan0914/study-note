import { memo, type ReactNode, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { isApiError } from '../api/client'
import { queries } from '../api/queries'
import type { NoteDetail } from '../api/types'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Markdown } from '../components/markdown/LazyMarkdown'
import { useDeleteNote } from '../components/notes/DeleteNoteDialog'
import { LastAttemptLink } from '../components/notes/LastAttemptLink'
import { NoteNotFound } from '../components/notes/NoteNotFound'
import { SummaryCard } from '../components/notes/SummaryCard'
import { Badge, Button, Skeleton, Toast } from '../components/ui'
import { describeError } from '../lib/errors'
import { parseNoteId } from '../lib/noteId'
import { notePollInterval } from '../lib/summary'
import { formatRelativeDate } from '../lib/time'
import { useFlashToast } from '../lib/useFlashToast'

export { DELETE_DESCRIPTION, DELETED_TOAST } from '../components/notes/DeleteNoteDialog'

/**
 * 상세(DESIGN 3.4). 제목 → 태그·수정일 → 요약 카드 → 퀴즈 카드 → 본문(마크다운).
 * PC(1024px~)는 본문 720px 왼쪽, 요약·퀴즈 카드 320px 오른쪽 사이드.
 * 요약이 PENDING이거나 퀴즈가 GENERATING인 동안만 3초마다 상세를 다시 읽는다(폴링, DESIGN 3.4). 퀴즈 카드는 자리만 둔다(#16 P6).
 */
export function NoteDetailPage() {
  const id = parseNoteId(useParams().id)
  const navigate = useNavigate()
  const note = useQuery({
    ...queries.note(id ?? 0),
    enabled: id !== null,
    refetchInterval: (query) => notePollInterval(query.state.data),
  })
  const del = useDeleteNote(id)
  // 저장 후 넘어오면 "저장했어요" 등(작성/수정 화면이 넘긴 토스트)
  const { toast, closeToast } = useFlashToast()

  const loaded = note.data

  return (
    <>
      <TopBar
        left={
          <IconButton label="목록으로" onClick={() => navigate('/')}>
            ←
          </IconButton>
        }
        right={
          loaded && (
            <>
              <IconButton label="수정" onClick={() => navigate(`/notes/${loaded.id}/edit`)}>
                ✎
              </IconButton>
              <MoreMenu onDelete={del.openConfirm} />
            </>
          )
        }
      />
      {id === null ? (
        <NoteNotFound />
      ) : note.isPending ? (
        <Page width="detail">
          <div className="mx-auto max-w-content pc:mx-0">
            <Skeleton lines={1} className="w-2/3" label="노트 불러오는 중" />
            <Skeleton lines={6} className="mt-8" />
          </div>
        </Page>
      ) : note.isError ? (
        isApiError(note.error) && note.error.code === 'NOT_FOUND' ? (
          <NoteNotFound />
        ) : (
          <Page className="flex flex-col items-center gap-3 pt-16 text-center">
            <p role="alert">{describeError(note.error).message}</p>
            <Button variant="secondary" loading={note.isFetching} onClick={() => void note.refetch()}>
              다시 시도
            </Button>
          </Page>
        )
      ) : (
        <NoteView note={note.data} dataUpdatedAt={note.dataUpdatedAt} />
      )}

      {del.dialog}
      {toast && <Toast message={toast} onClose={closeToast} />}
    </>
  )
}

function NoteView({ note, dataUpdatedAt }: { note: NoteDetail; dataUpdatedAt: number }) {
  return (
    // 휴대폰: 제목·태그 → 카드 → 본문 한 열. PC: 왼쪽 열 제목·본문, 오른쪽 열 카드(위에 붙어 따라옴).
    <Page width="detail" className="pc:grid pc:grid-cols-[minmax(0,720px)_320px] pc:justify-center pc:gap-x-8">
      <header className="min-w-0 pc:col-start-1 pc:row-start-1">
        <h1 className="text-title">{note.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-text-muted">
          {note.tags.length > 0 && (
            <ul className="flex flex-wrap gap-1" aria-label="태그">
              {note.tags.map((t) => (
                <li key={t}>
                  <Badge>{t}</Badge>
                </li>
              ))}
            </ul>
          )}
          <span>
            <time dateTime={note.updatedAt}>{formatRelativeDate(note.updatedAt)}</time> 수정
          </span>
        </div>
      </header>

      <aside
        aria-label="AI 요약과 퀴즈"
        className="mt-6 space-y-3 pc:sticky pc:top-[calc(56px+24px)] pc:col-start-2 pc:row-span-2 pc:row-start-1 pc:mt-0 pc:self-start"
      >
        <SummaryCard note={note} dataUpdatedAt={dataUpdatedAt} />
        <CardSlot title="퀴즈">
          {note.lastAttempt && <LastAttemptLink noteId={note.id} attempt={note.lastAttempt} />}
        </CardSlot>
      </aside>

      <article className="mt-6 min-w-0 pc:col-start-1 pc:row-start-2">
        <NoteBody body={note.body} />
      </article>
    </Page>
  )
}

/** 본문 마크다운. 폴링으로 화면이 다시 그려져도 본문이 같으면 다시 파싱하지 않는다. */
const NoteBody = memo(function NoteBody({ body }: { body: string }) {
  return <Markdown>{body}</Markdown>
})

/** 퀴즈(#16 P6) 카드 자리. 자리와 크기만 잡아 둔다. */
function CardSlot({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="rounded-card border border-border p-4" aria-label={title}>
      <h2 className="text-heading">{title}</h2>
      <p className="mt-1 text-small text-text-muted">준비 중이에요.</p>
      {children}
    </section>
  )
}

/** 상단 바 더보기(⋯) 메뉴: 지금은 삭제만 있다(DESIGN 3.4). */
function MoreMenu({ onDelete }: { onDelete: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <IconButton label="더보기" onClick={() => setOpen((v) => !v)}>
        ⋯
      </IconButton>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1 min-w-[160px] rounded-control border border-border bg-bg p-1 shadow-float">
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onDelete()
            }}
            className="flex h-touch w-full items-center rounded-control px-3 text-left text-small text-danger hover:bg-danger-soft"
          >
            삭제
          </button>
        </div>
      )}
    </div>
  )
}
