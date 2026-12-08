import { useCallback, useEffect, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { queries } from '../api/queries'
import type { NoteListItem } from '../api/types'
import { AppMenu } from '../components/layout/AppMenu'
import { Page } from '../components/layout/Page'
import { TopBar } from '../components/layout/TopBar'
import { AiUsageNotice } from '../components/notes/AiUsageNotice'
import { NoteCard } from '../components/notes/NoteCard'
import { TagFilter } from '../components/notes/TagFilter'
import { Button, Skeleton, Toast } from '../components/ui'
import { useDelayedFlag } from '../lib/useDelayedFlag'

export const PAGE_SIZE = 20
/** 첫 요청이 이만큼 넘게 걸리면 Render 무료 서버가 깨어나는 중으로 본다(DESIGN 3.2). */
export const WAKING_AFTER_MS = 3_000

export const EMPTY_MESSAGE = '첫 노트를 써 보세요. 저장하면 AI가 요약과 퀴즈를 만들어 줘요.'
export const LOAD_FAILED_MESSAGE = '목록을 불러오지 못했어요'
export const WAKING_MESSAGE = '서버를 깨우는 중이에요. 최대 1분 걸릴 수 있어요.'

/** 다른 화면이 목록으로 보내며 띄울 토스트(예: 삭제 후 "노트를 지웠어요"). */
export interface ListLocationState {
  toast?: string
}

/**
 * 목록(DESIGN 3.2). 최신 수정순, 태그 칩으로 거르기(?tag=, 대소문자 무시), "더 보기"로 다음 페이지.
 * 페이지마다 쿼리 키 ['notes', {tag, page}]로 따로 캐시한다.
 */
export function NoteListPage() {
  const [params, setParams] = useSearchParams()
  const tag = params.get('tag')?.trim() || null
  const location = useLocation()
  const navigate = useNavigate()
  const [toast, setToast] = useState<string | null>(() => (location.state as ListLocationState | null)?.toast ?? null)

  // 새로고침·뒤로 가기에서 토스트가 다시 뜨지 않게 history state를 비운다.
  useEffect(() => {
    if ((location.state as ListLocationState | null)?.toast) {
      navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
    }
  }, [location, navigate])

  const closeToast = useCallback(() => setToast(null), [])

  function selectTag(next: string | null) {
    setParams(next ? { tag: next } : {}, { replace: false })
  }

  return (
    <>
      <TopBar
        title={<h1>study-note</h1>}
        right={
          <>
            <Link
              to="/notes/new"
              className="hidden h-touch items-center rounded-control bg-primary px-4 text-small font-semibold text-white hover:bg-primary-hover pc:inline-flex"
            >
              새 노트
            </Link>
            <AppMenu />
          </>
        }
      />
      {/* 휴대폰은 떠 있는 새 노트 버튼(아래 80px)에 마지막 카드가 가리지 않게 아래 여백을 더 둔다. */}
      <Page className="pb-28 pc:pb-12">
        <AiUsageNotice className="mb-3" />
        <TagFilter selected={tag} onSelect={selectTag} />
        {/* 태그가 바뀌면 페이지 수를 처음으로 되돌린다. */}
        <NoteList key={tag?.toLowerCase() ?? ''} tag={tag} />
      </Page>
      {/* 휴대폰: 오른쪽 아래 떠 있는 원형 버튼 56px. PC는 상단 바 "새 노트". */}
      <Link
        to="/notes/new"
        aria-label="새 노트"
        className="fixed bottom-[calc(24px+env(safe-area-inset-bottom))] right-4 z-20 grid h-14 w-14 place-items-center rounded-full bg-primary text-[28px] text-white shadow-float hover:bg-primary-hover pc:hidden"
      >
        <span aria-hidden="true">+</span>
      </Link>
      {toast && <Toast message={toast} onClose={closeToast} />}
    </>
  )
}

function NoteList({ tag }: { tag: string | null }) {
  const [pageCount, setPageCount] = useState(1)
  const results = useQueries({
    queries: Array.from({ length: pageCount }, (_, page) =>
      queries.notes({ tag: tag ?? undefined, page, size: PAGE_SIZE }),
    ),
  })
  const first = results[0]
  const last = results[results.length - 1]
  const waking = useDelayedFlag(first.isPending, WAKING_AFTER_MS)

  if (first.isPending) {
    return (
      <section aria-label="노트 목록" className="mt-4">
        {waking && (
          <p role="status" className="mb-3 text-small text-text-muted">
            {WAKING_MESSAGE}
          </p>
        )}
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="card" />
          ))}
        </div>
      </section>
    )
  }

  if (first.isError) {
    return (
      <section aria-label="노트 목록" className="mt-12 flex flex-col items-center gap-3 text-center">
        <p role="alert" className="text-body">
          {LOAD_FAILED_MESSAGE}
        </p>
        <Button variant="secondary" loading={first.isFetching} onClick={() => void first.refetch()}>
          다시 시도
        </Button>
      </section>
    )
  }

  // 이미 받은 페이지만 이어 붙인다(뒤 페이지가 실패해도 앞 페이지는 보인다). 페이지 사이 중복 id는 앞쪽을 둔다.
  const seen = new Set<number>()
  const items: NoteListItem[] = []
  for (const r of results) {
    for (const n of r.data?.items ?? []) {
      if (seen.has(n.id)) continue
      seen.add(n.id)
      items.push(n)
    }
  }

  if (items.length === 0) {
    return tag ? (
      <section aria-label="노트 목록" className="mt-12 text-center">
        <p className="text-body">
          <span className="font-semibold">{tag}</span> 노트가 없어요
        </p>
        <Link to="/" className="mt-3 inline-flex h-touch items-center px-2 text-small text-primary underline">
          전체 보기
        </Link>
      </section>
    ) : (
      <section aria-label="노트 목록" className="mt-12 flex flex-col items-center gap-4 text-center">
        <p className="text-body">{EMPTY_MESSAGE}</p>
        <Link
          to="/notes/new"
          className="inline-flex h-touch items-center rounded-control bg-primary px-4 text-small font-semibold text-white hover:bg-primary-hover"
        >
          새 노트
        </Link>
      </section>
    )
  }

  const hasNext = last.data?.hasNext === true
  return (
    <section aria-label="노트 목록" className="mt-4">
      <ul className="space-y-3">
        {items.map((n) => (
          <li key={n.id}>
            <NoteCard note={n} />
          </li>
        ))}
      </ul>
      {last.isError ? (
        <div className="mt-4 flex flex-col items-center gap-2 text-center">
          <p role="alert" className="text-small">
            {LOAD_FAILED_MESSAGE}
          </p>
          <Button variant="secondary" loading={last.isFetching} onClick={() => void last.refetch()}>
            다시 시도
          </Button>
        </div>
      ) : (
        (hasNext || last.isPending) && (
          <div className="mt-4 flex justify-center">
            <Button variant="secondary" loading={last.isPending} onClick={() => setPageCount((c) => c + 1)}>
              더 보기
            </Button>
          </div>
        )
      )}
    </section>
  )
}
