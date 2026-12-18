import { useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, isApiError, redirectToLogin } from '../api/client'
import { queries, queryKeys } from '../api/queries'
import type { NoteDetail, NoteInput } from '../api/types'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Markdown } from '../components/markdown/LazyMarkdown'
import { preloadMarkdown } from '../components/markdown/loadMarkdown'
import { useDeleteNote } from '../components/notes/DeleteNoteDialog'
import { NoteNotFound } from '../components/notes/NoteNotFound'
import { TagInput } from '../components/notes/TagInput'
import { Banner, Button, Dialog, Skeleton, TextField, Toast } from '../components/ui'
import { cn } from '../lib/cn'
import { describeError, NOTE_BODY_MAX } from '../lib/errors'
import {
  addTags,
  bodyCounter,
  fieldErrorsFromServer,
  isDirty,
  LEAVE_TITLE,
  SAVE_FAILED_TOAST,
  SESSION_EXPIRED_NOTICE,
  TITLE_MAX,
  validateNoteForm,
  type FieldErrors,
  type NoteFormValues,
} from '../lib/noteForm'
import type { ToastLocationState } from '../lib/useFlashToast'
import { parseNoteId } from '../lib/noteId'
import { loginPathFor } from '../lib/safeNext'
import { useLeaveGuard } from '../lib/useLeaveGuard'
import { useSessionExpiryGuard } from '../lib/useSessionExpiryGuard'

export const SAVED_TOAST = '저장했어요'
/** 본문이 바뀌어 요약을 다시 만들기 시작했을 때(PUT 응답 summaryRegenerated). DESIGN 3.3에 문구가 없어 최소 문구로 둔다. */
export const SAVED_REGENERATING_TOAST = '저장했어요. 요약을 다시 만들고 있어요.'
export const EMPTY_PREVIEW = '미리 볼 내용이 없어요.'

const EMPTY: NoteFormValues = { title: '', body: '', tags: [] }

/**
 * 작성(/notes/new)·수정(/notes/:id/edit) 한 화면(DESIGN 3.3).
 * 수정은 GET /api/notes/{id}로 채우고, 채운 뒤에는 다시 불러와도 입력을 덮어쓰지 않는다(폼은 처음 값만 받는다).
 */
export function NoteEditPage() {
  const rawId = useParams().id
  const isNew = rawId === undefined
  const id = isNew ? null : parseNoteId(rawId)
  const note = useQuery({ ...queries.note(id ?? 0), enabled: id !== null })
  // 처음 불러온 값을 들고 있는다. 그 뒤 노트 쿼리가 비거나(401 뒤 캐시 비우기 등) 실패해도 폼과 이탈 경고를 내리지 않는다.
  const [firstLoaded, setFirstLoaded] = useState<(NoteFormValues & { id: number }) | null>(null)
  if (note.data && note.data.id === id && firstLoaded?.id !== id) {
    setFirstLoaded({ id: note.data.id, title: note.data.title, body: note.data.body, tags: note.data.tags })
  }

  if (isNew) return <NoteForm key="new" initial={EMPTY} noteId={null} />
  if (id === null) return <LoadingShell title="노트 수정" body={<NoteNotFound />} />
  if (firstLoaded && firstLoaded.id === id) {
    const { id: loadedId, ...initial } = firstLoaded
    return <NoteForm key={loadedId} noteId={loadedId} initial={initial} />
  }
  if (note.isPending) {
    return (
      <LoadingShell
        title="노트 수정"
        body={
          <Page>
            <Skeleton lines={1} label="노트 불러오는 중" />
            <Skeleton lines={8} className="mt-8" />
          </Page>
        }
      />
    )
  }
  if (note.isError) {
    return (
      <LoadingShell
        title="노트 수정"
        body={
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
        }
      />
    )
  }
  // 첫 데이터가 온 렌더: 위에서 firstLoaded를 채웠으므로 다음 렌더에 폼이 그려진다.
  return null
}

/** 불러오는 중·없음·실패일 때의 상단 바(저장 비활성) + 본문 */
function LoadingShell({ title, body }: { title: string; body: ReactNode }) {
  const navigate = useNavigate()
  return (
    <>
      <TopBar
        left={
          <IconButton label="뒤로" onClick={() => navigate(-1)}>
            ←
          </IconButton>
        }
        title={<h1>{title}</h1>}
        centerTitle
        right={
          <Button variant="ghost" disabled>
            저장
          </Button>
        }
      />
      {body}
    </>
  )
}

type Tab = 'write' | 'preview'

function NoteForm({ initial, noteId }: { initial: NoteFormValues; noteId: number | null }) {
  const isNew = noteId === null
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const formId = useId()

  const [title, setTitle] = useState(initial.title)
  const [body, setBody] = useState(initial.body)
  const [tags, setTags] = useState<string[]>(initial.tags)
  const [tagDraft, setTagDraft] = useState('')
  const [tab, setTab] = useState<Tab>('write')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [toast, setToast] = useState<string | null>(null)

  const titleRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const writeTabRef = useRef<HTMLButtonElement>(null)
  const previewTabRef = useRef<HTMLButtonElement>(null)

  const tagsQuery = useQuery(queries.tags())
  const knownTags = useMemo(() => tagsQuery.data?.items ?? [], [tagsQuery.data])

  const dirty = isDirty(initial, { title, body, tags, tagDraft })
  const { blocker, allowLeave } = useLeaveGuard(dirty)
  const del = useDeleteNote(noteId, { beforeLeave: allowLeave })
  // 바뀐 내용이 있는 동안 401(세션 만료)이 오면 로그인 이동을 미루고 배너로 알린다(Chloe 확정 A안).
  const { expired } = useSessionExpiryGuard(dirty)
  const [loginConfirmOpen, setLoginConfirmOpen] = useState(false)

  /** 확인을 마친 뒤 로그인으로: 이탈 경고를 끄고 기본 401 처리(캐시 비우기 + /login?next=지금 화면)로 보낸다. */
  function goToLogin() {
    setLoginConfirmOpen(false)
    allowLeave()
    redirectToLogin(loginPathFor(location.pathname + location.search))
  }

  /** "다시 로그인"·만료 뒤 저장: 입력이 있으면 나가기 경고를 먼저 거친다. */
  function requestLogin() {
    if (dirty) setLoginConfirmOpen(true)
    else goToLogin()
  }

  const counter = bodyCounter(body.length)
  const tooLong = body.length > NOTE_BODY_MAX

  const save = useMutation({
    mutationFn: (input: NoteInput) =>
      isNew ? api.post<NoteDetail>('/notes', input) : api.put<NoteDetail>(`/notes/${noteId}`, input),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.note(saved.id), saved)
      void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.tags })
      // 요약 생성이 AI 사용량을 쓰므로 다음에 볼 때 새로 읽는다.
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage })
      allowLeave()
      const state: ToastLocationState = { toast: saved.summaryRegenerated ? SAVED_REGENERATING_TOAST : SAVED_TOAST }
      navigate(`/notes/${saved.id}`, { replace: true, state })
    },
    onError: (e) => {
      // 401: 입력이 있으면 가로채기가 배너를 띄웠고, 없으면 이미 로그인으로 이동 중이다.
      if (isApiError(e) && e.code === 'UNAUTHENTICATED') return
      if (isApiError(e) && e.code === 'VALIDATION') {
        const fieldErrors = fieldErrorsFromServer(e.fields)
        if (Object.keys(fieldErrors).length > 0) {
          showErrors(fieldErrors)
          return
        }
      }
      if (isApiError(e) && e.code === 'NOTE_TOO_LONG') {
        showErrors({ body: describeError(e).message ?? undefined })
        return
      }
      // 그 밖(네트워크·5xx·CSRF·없는 노트 등): 입력은 그대로 두고 토스트만.
      setToast(SAVE_FAILED_TOAST)
    },
  })

  function showErrors(next: FieldErrors) {
    setErrors(next)
    // 첫 오류 필드로 포커스(본문 오류면 쓰기 탭으로)
    if (next.title) titleRef.current?.focus()
    else if (next.body) {
      setTab('write')
      requestAnimationFrame(() => bodyRef.current?.focus())
    }
  }

  function clearError(field: keyof FieldErrors) {
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }))
  }

  function onSubmit(e?: FormEvent) {
    e?.preventDefault()
    if (save.isPending || tooLong) return
    // 세션이 만료된 뒤에는 저장해도 401이므로 로그인으로 보낸다(입력이 있으면 나가기 경고 먼저).
    if (expired) {
      requestLogin()
      return
    }
    // 아직 칩으로 만들지 않은 태그 입력도 함께 저장한다.
    const finalTags = tagDraft.trim() ? addTags(tags, tagDraft, knownTags) : tags
    if (finalTags !== tags) {
      setTags(finalTags)
      setTagDraft('')
    }
    const clientErrors = validateNoteForm({ title, body })
    if (Object.keys(clientErrors).length > 0) {
      showErrors(clientErrors)
      return
    }
    setErrors({})
    save.mutate({ title: title.trim(), body, tags: finalTags })
  }

  function onTabKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const next: Tab = e.key === 'Home' ? 'write' : e.key === 'End' ? 'preview' : tab === 'write' ? 'preview' : 'write'
    setTab(next)
    ;(next === 'write' ? writeTabRef : previewTabRef).current?.focus()
  }

  const counterId = `${formId}-counter`
  const bodyErrorId = `${formId}-body-error`
  const writePanelId = `${formId}-write`
  const previewPanelId = `${formId}-preview`

  return (
    <>
      <TopBar
        left={
          <IconButton label="뒤로" onClick={() => navigate(isNew ? '/' : `/notes/${noteId}`)}>
            ←
          </IconButton>
        }
        title={<h1>{isNew ? '새 노트' : '노트 수정'}</h1>}
        centerTitle
        right={
          <Button
            variant="ghost"
            type="submit"
            form={formId}
            loading={save.isPending}
            disabled={tooLong}
            aria-describedby={tooLong ? counterId : undefined}
          >
            저장
          </Button>
        }
      />
      <Page>
        {expired && (
          <Banner tone="warning" alert className="mb-5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span>{SESSION_EXPIRED_NOTICE}</span>
              <button
                type="button"
                onClick={requestLogin}
                className="-my-2 inline-flex h-touch shrink-0 items-center font-semibold underline underline-offset-2"
              >
                다시 로그인
              </button>
            </div>
          </Banner>
        )}
        <form id={formId} noValidate onSubmit={onSubmit} className="space-y-5">
          <TextField
            ref={titleRef}
            label="제목"
            value={title}
            maxLength={TITLE_MAX}
            autoComplete="off"
            enterKeyHint="next"
            error={errors.title}
            onChange={(e) => {
              setTitle(e.target.value)
              clearError('title')
            }}
            onKeyDown={(e) => {
              // 제목에서 Enter로 저장되지 않게 한다(한 줄 입력의 기본 제출 막기).
              if (e.key === 'Enter') e.preventDefault()
            }}
          />

          <TagInput
            tags={tags}
            onTagsChange={(next) => {
              setTags(next)
              clearError('tags')
            }}
            draft={tagDraft}
            onDraftChange={setTagDraft}
            known={knownTags}
            error={errors.tags}
          />

          <div>
            <div className="mb-1.5 flex items-end justify-between gap-2">
              <label htmlFor={`${formId}-body`} className="text-small font-semibold">
                본문
              </label>
              <div role="tablist" aria-label="본문 보기" className="flex rounded-control bg-surface p-0.5">
                {(
                  [
                    ['write', '쓰기', writeTabRef, writePanelId],
                    ['preview', '미리보기', previewTabRef, previewPanelId],
                  ] as const
                ).map(([key, label, ref, panelId]) => (
                  <button
                    key={key}
                    ref={ref}
                    type="button"
                    role="tab"
                    id={`${panelId}-tab`}
                    aria-selected={tab === key}
                    aria-controls={panelId}
                    tabIndex={tab === key ? 0 : -1}
                    onClick={() => setTab(key)}
                    onKeyDown={onTabKeyDown}
                    // 미리보기를 누르기 전에 렌더러 청크를 받아 둔다.
                    onPointerEnter={key === 'preview' ? preloadMarkdown : undefined}
                    onFocus={key === 'preview' ? preloadMarkdown : undefined}
                    className={cn(
                      'h-touch min-w-[72px] rounded-[6px] px-3 text-small transition-colors',
                      tab === key ? 'bg-bg font-semibold text-text shadow-sm' : 'text-text-muted hover:text-text',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div id={writePanelId} role="tabpanel" aria-labelledby={`${writePanelId}-tab`} hidden={tab !== 'write'}>
              <textarea
                ref={bodyRef}
                id={`${formId}-body`}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value)
                  clearError('body')
                }}
                aria-invalid={errors.body || tooLong ? true : undefined}
                aria-describedby={[counterId, errors.body ? bodyErrorId : null].filter(Boolean).join(' ')}
                placeholder="마크다운으로 쓸 수 있어요"
                className={cn(
                  'block min-h-[50dvh] w-full resize-y rounded-control border border-border bg-bg px-3 py-3 font-sans text-body text-text outline-none',
                  'placeholder:text-text-subtle focus:border-primary focus:shadow-[0_0_0_3px_theme(colors.primary.soft)]',
                  (errors.body || tooLong) && 'border-danger focus:border-danger focus-visible:ring-danger',
                )}
              />
            </div>
            <div
              id={previewPanelId}
              role="tabpanel"
              aria-labelledby={`${previewPanelId}-tab`}
              hidden={tab !== 'preview'}
              tabIndex={0}
              className="min-h-[50dvh] rounded-control border border-border px-3 py-3"
            >
              {tab === 'preview' &&
                (body.trim() ? (
                  <Markdown>{body}</Markdown>
                ) : (
                  <p className="text-small text-text-muted">{EMPTY_PREVIEW}</p>
                ))}
            </div>

            <p
              id={counterId}
              className={cn(
                'mt-1.5 flex flex-wrap justify-end gap-x-2 text-caption tabular-nums',
                counter.tone === 'over' ? 'text-danger' : counter.tone === 'warning' ? 'text-warning' : 'text-text-muted',
              )}
            >
              {counter.overMessage && <span>{counter.overMessage}</span>}
              <span>{counter.text}</span>
            </p>
            {errors.body && (
              <p id={bodyErrorId} role="alert" className="mt-1 text-small text-danger">
                {errors.body}
              </p>
            )}
          </div>
        </form>

        {!isNew && (
          <section aria-label="노트 삭제" className="mt-10 border-t border-border pt-6">
            <Button variant="danger" onClick={del.openConfirm}>
              노트 삭제
            </Button>
          </section>
        )}
      </Page>

      {del.dialog}
      <Dialog
        open={blocker.state === 'blocked' || loginConfirmOpen}
        title={LEAVE_TITLE}
        confirmLabel="나가기"
        cancelLabel="계속 쓰기"
        onConfirm={() => {
          if (loginConfirmOpen || expired) {
            // 세션이 만료됐으면 고른 곳 대신 로그인으로(돌아오면 이 화면으로)
            blocker.reset?.()
            goToLogin()
          } else blocker.proceed?.()
        }}
        onClose={() => {
          setLoginConfirmOpen(false)
          blocker.reset?.()
        }}
      />
      {toast && <Toast message={toast} tone="error" onClose={() => setToast(null)} />}
    </>
  )
}
