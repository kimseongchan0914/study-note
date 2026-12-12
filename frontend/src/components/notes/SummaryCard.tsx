import { memo, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, isApiError } from '../../api/client'
import { queryKeys } from '../../api/queries'
import type { AiUsage, NoteDetail, SummaryRegenerateResponse } from '../../api/types'
import { summaryLimitText } from '../../lib/aiUsage'
import { cn } from '../../lib/cn'
import { aiLimitMessage, describeError, failReasonMessage } from '../../lib/errors'
import { isSummaryRebuildingAfterEdit, regenRemaining } from '../../lib/summary'
import { isPast } from '../../lib/time'
import { useAiUsage } from '../../lib/useAiUsage'
import { Markdown } from '../markdown/LazyMarkdown'
import { Banner, Button, Skeleton, Spinner } from '../ui'

export const SUMMARY_PENDING_TEXT = '요약을 만들고 있어요'
export const SUMMARY_REBUILDING_TEXT = '노트가 바뀌어 요약을 다시 만들고 있어요'
export const SUMMARY_FAILED_TITLE = '요약을 만들지 못했어요'
export const SUMMARY_UNBLOCKED_TEXT = '이제 다시 만들 수 있어요'
export const REGEN_EXHAUSTED_TEXT = '오늘 다시 만들기를 다 썼어요'

/** "다시 생성"을 눌렀을 때 카드 안에 잠깐 보이는 안내 줄(DESIGN 4장). 카드 상태는 바꾸지 않는다. */
interface Notice {
  tone: 'warning' | 'danger'
  text: string
  /** 이 안내를 띄울 때의 상세 dataUpdatedAt. 상세를 다시 읽으면(새로고침·폴링) 사라진다. */
  at: number
}

type SummaryNote = Pick<NoteDetail, 'id' | 'createdAt' | 'updatedAt' | 'summary'>

interface SummaryCardProps {
  note: SummaryNote
  /** 상세 쿼리의 dataUpdatedAt(429 안내 줄을 다음 읽기 때 지우는 데 씀) */
  dataUpdatedAt: number
}

/**
 * 상세 요약 카드(DESIGN 3.4, API.md §5). 상태 4가지 PENDING·DONE·FAILED·LIMITED.
 * - 하루 AI 사용량 숫자(used/limit)는 어디에도 쓰지 않는다(DESIGN v0.5). 남은 다시 만들기 횟수만 "다시 생성" 아래에.
 * - 폴링은 상세 쿼리(NoteDetailPage)가 한다. 이 카드는 받은 상태만 그린다.
 */
export function SummaryCard({ note, dataUpdatedAt }: SummaryCardProps) {
  const { summary } = note
  const usage = useAiUsage().data
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<Notice | null>(null)
  // 요청 시점 429 REGEN을 받으면 이 화면에 있는 동안 세는 버튼만 비활성(DESIGN 4장).
  const [regenRejected, setRegenRejected] = useState(false)

  const regenerate = useMutation({
    mutationFn: () => api.post<SummaryRegenerateResponse>(`/notes/${note.id}/summary/regenerate`),
    onSuccess: () => {
      setNotice(null)
      // 바로 생성 중 카드로 바꾸고(깜빡임 없이) 상세를 다시 읽어 폴링을 시작한다. 남은 횟수가 바뀌므로 usage도.
      queryClient.setQueryData<NoteDetail>(queryKeys.note(note.id), (old) =>
        old ? { ...old, summary: { status: 'PENDING', lines: null, failReason: null, updatedAt: new Date().toISOString() } } : old,
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.note(note.id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll })
    },
    onError: (error) => {
      // 401은 client가 처리한다(로그인으로 이동). 여기서는 따로 다루지 않는다.
      if (isApiError(error) && error.code === 'AI_LIMIT_REACHED') {
        const { reason, resetAt } = error.meta ?? {}
        // DAILY·PROVIDER 뒤 usage 다시 읽기는 MutationCache 전역(createQueryClient)이 한다.
        if (reason === 'REGEN') setRegenRejected(true)
        const text = reason === 'REGEN' ? aiLimitMessage('REGEN', resetAt) : summaryLimitText(typeof resetAt === 'string' ? resetAt : usage?.resetAt)
        setNotice({ tone: 'warning', text, at: dataUpdatedAt })
        return
      }
      setNotice({ tone: 'danger', text: describeError(error).message ?? '', at: dataUpdatedAt })
    },
  })

  const shownNotice = notice && notice.at === dataUpdatedAt ? notice : null
  const regenButton = (
    <RegenButton
      usage={usage}
      rejected={regenRejected}
      loading={regenerate.isPending}
      onClick={() => regenerate.mutate()}
    />
  )

  return (
    <section
      aria-label="AI 요약"
      className={cn(
        'rounded-card border p-4',
        summary.status === 'FAILED' ? 'border-danger/30 bg-danger-soft' : 'border-border bg-bg',
      )}
    >
      <div className="flex items-center gap-2">
        <h2 className="text-heading">
          <span aria-hidden="true" className="mr-1 text-primary">
            ✦
          </span>
          AI 요약
        </h2>
        {summary.status === 'PENDING' && <Spinner className="ml-auto text-text-muted" />}
      </div>

      {/* 상태 변화(요약 완료 등)를 읽어 준다(DESIGN 9장) */}
      <div aria-live="polite" className="mt-3">
        {summary.status === 'PENDING' && (
          <>
            <Skeleton lines={3} delayMs={0} label="요약 만드는 중" />
            <p className="mt-3 text-small text-text-muted">
              {isSummaryRebuildingAfterEdit(note) ? SUMMARY_REBUILDING_TEXT : SUMMARY_PENDING_TEXT}
            </p>
          </>
        )}

        {summary.status === 'DONE' && <SummaryLines lines={summary.lines ?? []} />}

        {summary.status === 'FAILED' && <FailedBody failReason={summary.failReason} regenButton={regenButton} />}

        {summary.status === 'LIMITED' && <LimitedBody usage={usage} regenButton={regenButton} />}
      </div>

      {shownNotice && (
        <Banner tone={shownNotice.tone} className="mt-3">
          {shownNotice.text}
        </Banner>
      )}
    </section>
  )
}

/** 요약 줄 목록. 각 줄은 마크다운일 수 있어 본문과 같은 렌더러로 그린다. 폴링으로 다시 그려져도 줄이 같으면 다시 렌더하지 않는다. */
const SummaryLines = memo(function SummaryLines({ lines }: { lines: string[] }) {
  if (lines.length === 0) return <p className="text-small text-text-muted">요약 내용이 없어요.</p>
  return (
    <ul className="list-disc space-y-2 pl-5">
      {lines.map((line, i) => (
        <li key={i} className="min-w-0 [overflow-wrap:anywhere]">
          <Markdown skeletonLines={1}>
            {line}
          </Markdown>
        </li>
      ))}
    </ul>
  )
})

function FailedBody({ failReason, regenButton }: { failReason: NoteDetail['summary']['failReason']; regenButton: ReactNode }) {
  const { message } = failReasonMessage(failReason)
  // 설정 오류는 다시 만들어도 같으므로 버튼 없음(DESIGN 3.4 "설정 오류")
  const canRegenerate = failReason !== 'AI_CONFIG_ERROR'
  return (
    <div className="text-danger">
      <p className="text-small font-semibold">{SUMMARY_FAILED_TITLE}</p>
      <p className="mt-1 text-small">{message}</p>
      {canRegenerate && <div className="mt-3">{regenButton}</div>}
    </div>
  )
}

function LimitedBody({ usage, regenButton }: { usage: AiUsage | undefined; regenButton: ReactNode }) {
  // usage를 아직 못 읽었으면 막힌 것으로 본다(버튼 없음). 풀렸으면(summaryBlocked false 또는 resetAt 지남) 버튼을 보인다.
  const unblocked = !!usage && (!usage.summaryBlocked || isPast(usage.resetAt))
  if (unblocked) {
    return (
      <div>
        <p className="text-small text-text">{SUMMARY_UNBLOCKED_TEXT}</p>
        <div className="mt-3">{regenButton}</div>
      </div>
    )
  }
  return (
    <p className="flex items-start gap-2 text-small text-warning">
      <span aria-hidden="true" className="shrink-0">
        ⚠
      </span>
      <span className="min-w-0">{summaryLimitText(usage?.resetAt)}</span>
    </p>
  )
}

/**
 * "다시 생성"(재생성 횟수에 셈) + 바로 아래 "오늘 다시 만들기 N번 남음"(DESIGN 3.4).
 * 남은 횟수가 0이거나 요청 시점 429 REGEN을 받았으면 버튼 비활성 + "오늘 다시 만들기를 다 썼어요".
 * usage를 못 읽었으면 횟수 줄 없이 버튼만 둔다(서버가 막으면 429 안내가 뜬다).
 */
function RegenButton({
  usage,
  rejected,
  loading,
  onClick,
}: {
  usage: AiUsage | undefined
  rejected: boolean
  loading: boolean
  onClick: () => void
}) {
  const remaining = usage ? regenRemaining(usage) : null
  const exhausted = rejected || remaining === 0
  return (
    <div>
      <Button variant="secondary" loading={loading} disabled={exhausted} onClick={onClick}>
        다시 생성
      </Button>
      {(exhausted || remaining !== null) && (
        <p className="mt-1.5 text-caption text-text-muted">
          {exhausted ? REGEN_EXHAUSTED_TEXT : `오늘 다시 만들기 ${remaining}번 남음`}
        </p>
      )}
    </div>
  )
}
