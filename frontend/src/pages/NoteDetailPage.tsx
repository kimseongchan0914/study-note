import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, isApiError } from '../api/client'
import { queries, queryKeys } from '../api/queries'
import type { NoteDetail } from '../api/types'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Markdown } from '../components/markdown/LazyMarkdown'
import { Badge, Button, Dialog, Skeleton } from '../components/ui'
import { describeError } from '../lib/errors'
import { formatRelativeDate } from '../lib/time'
import type { ListLocationState } from './NoteListPage'

export const DELETE_DESCRIPTION = '이 노트와 요약·퀴즈·점수 기록이 모두 지워져요'
export const DELETED_TOAST = '노트를 지웠어요'

function parseId(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,15}$/.test(raw)) return null
  const n = Number(raw)
  return n > 0 ? n : null
}

/**
 * 상세(DESIGN 3.4). 제목 → 태그·수정일 → 요약 카드 → 퀴즈 카드 → 본문(마크다운).
 * PC(1024px~)는 본문 720px 왼쪽, 요약·퀴즈 카드 320px 오른쪽 사이드.
 * 요약·퀴즈 카드는 자리만 둔다(#14 P5, #16 P6).
 */
export function NoteDetailPage() {
  const id = parseId(useParams().id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const note = useQuery({ ...queries.note(id ?? 0), enabled: id !== null })
  const [confirmOpen, setConfirmOpen] = useState(false)

  const remove = useMutation({
    mutationFn: () => api.delete(`/notes/${id}`),
    onSuccess: () => finishDelete(),
    onError: (e) => {
      // 이미 지워진 노트면 지운 것과 같다.
      if (isApiError(e) && e.code === 'NOT_FOUND') finishDelete()
    },
  })

  function finishDelete() {
    setConfirmOpen(false)
    // 상세 캐시는 지우지 않는다(지우면 아직 붙어 있는 이 화면이 다시 불러 404를 낸다). 목록·태그만 새로 읽게 한다.
    void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll })
    void queryClient.invalidateQueries({ queryKey: queryKeys.tags })
    const state: ListLocationState = { toast: DELETED_TOAST }
    navigate('/', { replace: true, state })
  }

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
              <MoreMenu
                onDelete={() => {
                  remove.reset()
                  setConfirmOpen(true)
                }}
              />
            </>
          )
        }
      />
      {id === null ? (
        <NotFound />
      ) : note.isPending ? (
        <Page width="detail">
          <div className="mx-auto max-w-content pc:mx-0">
            <Skeleton lines={1} className="w-2/3" label="노트 불러오는 중" />
            <Skeleton lines={6} className="mt-8" />
          </div>
        </Page>
      ) : note.isError ? (
        isApiError(note.error) && note.error.code === 'NOT_FOUND' ? (
          <NotFound />
        ) : (
          <Page className="flex flex-col items-center gap-3 pt-16 text-center">
            <p role="alert">{describeError(note.error).message}</p>
            <Button variant="secondary" loading={note.isFetching} onClick={() => void note.refetch()}>
              다시 시도
            </Button>
          </Page>
        )
      ) : (
        <NoteView note={note.data} />
      )}

      <Dialog
        open={confirmOpen}
        title="노트를 지울까요?"
        description={
          <>
            {DELETE_DESCRIPTION}
            {remove.isError && (
              <span role="alert" className="mt-2 block text-danger">
                {describeError(remove.error).message}
              </span>
            )}
          </>
        }
        confirmLabel="삭제"
        tone="danger"
        confirmLoading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => {
          if (!remove.isPending) setConfirmOpen(false)
        }}
      />
    </>
  )
}

function NoteView({ note }: { note: NoteDetail }) {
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
        <CardSlot title="AI 요약" />
        <CardSlot title="퀴즈" />
      </aside>

      <article className="mt-6 min-w-0 pc:col-start-1 pc:row-start-2">
        <Markdown>{note.body}</Markdown>
      </article>
    </Page>
  )
}

/** 요약(#14 P5)·퀴즈(#16 P6) 카드 자리. 자리와 크기만 잡아 둔다. */
function CardSlot({ title }: { title: string }) {
  return (
    <section className="rounded-card border border-border p-4" aria-label={title}>
      <h2 className="text-heading">{title}</h2>
      <p className="mt-1 text-small text-text-muted">준비 중이에요.</p>
    </section>
  )
}

function NotFound() {
  return (
    <Page className="flex flex-col items-center gap-3 pt-16 text-center">
      <p role="alert">노트를 찾을 수 없어요. 삭제됐을 수 있어요.</p>
      <Link to="/" className="inline-flex h-touch items-center px-2 text-small text-primary underline">
        목록으로
      </Link>
    </Page>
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
