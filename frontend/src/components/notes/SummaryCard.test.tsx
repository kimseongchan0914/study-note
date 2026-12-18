import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiUsage, FailReason, SummaryStatus } from '../../api/types'
import * as db from '../../mocks/db'
import { errorResponse, resetMockState } from '../../mocks/handlers'
import { setScenario } from '../../mocks/scenario'
import { setupMockServer } from '../../test/mockServer'
import { renderApp } from '../../test/renderApp'

const server = setupMockServer()
const FAR_FUTURE = Number.MAX_SAFE_INTEGER // 목 생성이 저절로 끝나지 않게(settle 안 함)

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

/** 요약 상태를 정해 둔 노트를 만든다. */
function noteWith(status: SummaryStatus, opts: { failReason?: FailReason | null; lines?: string[] | null } = {}) {
  const note = db.createNote({ title: '요약 테스트', body: '본문 문장입니다. 두 번째 문장입니다.', tags: [] })
  note.summary = {
    status,
    lines: status === 'DONE' ? (opts.lines ?? ['첫 줄 `code`', '둘째 줄 **강조**', '셋째 줄']) : null,
    failReason: opts.failReason ?? (status === 'LIMITED' ? 'AI_LIMIT_REACHED' : null),
    updatedAt: note.updatedAt,
    startedAt: FAR_FUTURE,
  }
  return note
}

function useUsage(over: Partial<AiUsage>) {
  server.use(http.get('/api/ai/usage', () => HttpResponse.json({ ...db.usage(), ...over })))
}

async function summaryCard() {
  return screen.findByRole('region', { name: 'AI 요약' })
}

describe('요약 카드 상태 4가지(DESIGN 3.4)', () => {
  it('PENDING: 줄 스켈레톤 + "요약을 만들고 있어요", 버튼 없음', async () => {
    const note = noteWith('PENDING')
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(within(card).getByRole('status', { name: '요약 만드는 중' })).toBeInTheDocument()
    expect(within(card).getByText('요약을 만들고 있어요')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })

  it('수정 후 요약 오래됨: 본문을 고쳐 PENDING이면 "노트가 바뀌어 요약을 다시 만들고 있어요"', async () => {
    const note = noteWith('DONE')
    note.createdAt = '2026-01-01T00:00:00Z'
    db.updateNote(note, { title: note.title, body: '고친 본문입니다.', tags: [] })
    note.summary.startedAt = FAR_FUTURE
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(within(card).getByText('노트가 바뀌어 요약을 다시 만들고 있어요')).toBeInTheDocument()
    expect(within(card).getByRole('status', { name: '요약 만드는 중' })).toBeInTheDocument()
  })

  it('DONE: 줄 목록을 본문과 같은 마크다운 렌더러로, 버튼 없음', async () => {
    const note = noteWith('DONE')
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    const items = await within(card).findAllByRole('listitem')
    expect(items).toHaveLength(3)
    await waitFor(() => expect(items[0].querySelector('.md code')).toHaveTextContent('code'))
    expect(items[1].querySelector('strong')).toHaveTextContent('강조')
    expect(within(card).queryByRole('button')).toBeNull()
  })

  it.each([
    ['AI_TEMPORARY', 'AI가 잠시 응답하지 않아요. 잠시 후 다시 시도해 주세요.'],
    ['AI_INVALID_OUTPUT', 'AI가 노트에 맞는 결과를 만들지 못했어요.'],
  ] as const)('FAILED(%s): 오류 문구 + "다시 생성" + 남은 횟수', async (reason, message) => {
    const note = noteWith('FAILED', { failReason: reason })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(within(card).getByText('요약을 만들지 못했어요')).toBeInTheDocument()
    expect(within(card).getByText(message)).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '다시 생성' })).toBeEnabled()
    expect(await within(card).findByText('오늘 다시 만들기 3번 남음')).toBeInTheDocument()
  })

  it('FAILED(AI_CONFIG_ERROR): "AI 설정에 문제가 있어요", 버튼 없음', async () => {
    const note = noteWith('FAILED', { failReason: 'AI_CONFIG_ERROR' })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(within(card).getByText('AI 설정에 문제가 있어요.')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })

  it('LIMITED(아직 막힘): 요약 한도 문구 + resetAt 한국 시간, 버튼 없음', async () => {
    setScenario('limited')
    const note = noteWith('LIMITED')
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(await within(card).findByText('오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })

  it('LIMITED(풀림): "이제 다시 만들 수 있어요" + "다시 생성"', async () => {
    const note = noteWith('LIMITED')
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(await within(card).findByText('이제 다시 만들 수 있어요')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '다시 생성' })).toBeInTheDocument()
  })

  it('LIMITED(resetAt이 지남): usage가 아직 막힘이라도 풀린 것으로 본다', async () => {
    useUsage({ summaryBlocked: true, quizBlocked: true, blocked: true, resetAt: '2020-01-01T08:00:00Z' })
    const note = noteWith('LIMITED')
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(await within(card).findByText('이제 다시 만들 수 있어요')).toBeInTheDocument()
  })
})

describe('다시 생성(POST …/summary/regenerate)', () => {
  it('FAILED에서 누르면 바로 생성 중 카드가 되고 남은 횟수가 줄어든다', async () => {
    const user = userEvent.setup()
    const note = noteWith('FAILED', { failReason: 'AI_TEMPORARY' })
    const posts: string[] = []
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST') posts.push(new URL(request.url).pathname)
    })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 생성' }))
    expect(await within(card).findByText('요약을 만들고 있어요')).toBeInTheDocument()
    expect(posts).toEqual([`/api/notes/${note.id}/summary/regenerate`])
    server.events.removeAllListeners('request:start')
    // 생성 중에는 버튼이 없다. 서버 regenUsed가 3이 됐는지 usage로 확인
    expect(db.usage().regenUsed).toBe(3)
  })

  it('429 DAILY: 카드 상태는 그대로, 경고 안내 줄 + usage 다시 읽기', async () => {
    const user = userEvent.setup()
    const note = noteWith('FAILED', { failReason: 'AI_TEMPORARY' })
    server.use(
      http.post('/api/notes/:id/summary/regenerate', () =>
        errorResponse(429, 'AI_LIMIT_REACHED', 'x', { meta: { reason: 'DAILY', resetAt: '2026-12-13T08:00:00Z' } }),
      ),
    )
    let usageGets = 0
    server.events.on('request:start', ({ request }) => {
      if (new URL(request.url).pathname === '/api/ai/usage') usageGets++
    })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    const before = usageGets
    await user.click(within(card).getByRole('button', { name: '다시 생성' }))
    expect(await within(card).findByText('오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')).toBeInTheDocument()
    expect(within(card).getByText('요약을 만들지 못했어요')).toBeInTheDocument()
    await waitFor(() => expect(usageGets).toBeGreaterThan(before))
    server.events.removeAllListeners('request:start')
  })

  it('429 PROVIDER(요약만 막힘, 목 summary-blocked): 같은 요약 한도 문구', async () => {
    const user = userEvent.setup()
    const note = noteWith('FAILED', { failReason: 'AI_INVALID_OUTPUT' })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    setScenario('summary-blocked')
    await user.click(within(card).getByRole('button', { name: '다시 생성' }))
    expect(await within(card).findByText(/^오늘 요약에 쓸 AI 사용량을 다 썼어요\. 오후 5시에 다시 쓸 수 있어요\.$/)).toBeInTheDocument()
  })

  it('429 REGEN: "오늘 다시 만들기를 다 썼어요. {시각}에…" + 세는 버튼 비활성', async () => {
    const user = userEvent.setup()
    const note = noteWith('FAILED', { failReason: 'AI_TEMPORARY' })
    server.use(
      http.post('/api/notes/:id/summary/regenerate', () =>
        errorResponse(429, 'AI_LIMIT_REACHED', 'x', { meta: { reason: 'REGEN', resetAt: '2026-12-13T08:00:00Z' } }),
      ),
    )
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 생성' }))
    expect(await within(card).findByText('오늘 다시 만들기를 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '다시 생성' })).toBeDisabled()
    expect(within(card).getByText('오늘 다시 만들기를 다 썼어요')).toBeInTheDocument()
  })

  it('남은 횟수 0: 버튼 비활성 + "오늘 다시 만들기를 다 썼어요"', async () => {
    useUsage({ regenUsed: 5, regenLimit: 5 })
    const note = noteWith('FAILED', { failReason: 'AI_TEMPORARY' })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    expect(await within(card).findByText('오늘 다시 만들기를 다 썼어요')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '다시 생성' })).toBeDisabled()
  })

  it('하루 AI 사용량 숫자(used/limit)는 어디에도 렌더하지 않는다', async () => {
    useUsage({ used: 17, limit: 23, regenUsed: 1, regenLimit: 5 })
    const note = noteWith('FAILED', { failReason: 'AI_TEMPORARY' })
    const { container } = renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    await within(card).findByText('오늘 다시 만들기 4번 남음')
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/17|23/)
    expect(text).not.toMatch(/\d+\s*\/\s*\d+\s*회/)
  })
})

describe('요청 실패 안내 줄 유지(DESIGN v0.9: 429·그 밖 오류 모두)', () => {
  const SUMMARY_LIMIT = '오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.'
  const FALLBACK = '문제가 생겼어요. 다시 시도해 주세요.'

  afterEach(() => {
    vi.useRealTimers()
    server.events.removeAllListeners('request:start')
  })

  function rejectOnce(reason: 'DAILY' | 'PROVIDER') {
    server.use(
      http.post(
        '/api/notes/:id/summary/regenerate',
        () => errorResponse(429, 'AI_LIMIT_REACHED', 'x', { meta: { reason, resetAt: '2026-12-13T08:00:00Z' } }),
        { once: true },
      ),
    )
  }

  function failOnce() {
    server.use(http.post('/api/notes/:id/summary/regenerate', () => errorResponse(500, 'INTERNAL', 'x'), { once: true }))
  }

  it.each([
    ['429 DAILY', () => rejectOnce('DAILY'), SUMMARY_LIMIT],
    ['429 PROVIDER', () => rejectOnce('PROVIDER'), SUMMARY_LIMIT],
    ['그 밖 오류(500)', failOnce, FALLBACK],
  ] as const)('%s 줄은 3초 폴링 뒤에도 남는다', async (_label, arrange, text) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    arrange()
    const note = noteWith('FAILED', { failReason: 'AI_TEMPORARY' })
    // 퀴즈가 만드는 중이라 상세가 3초마다 다시 읽힌다(notePollInterval)
    note.quizGen = { status: 'GENERATING', failReason: null, startedAt: FAR_FUTURE }
    let noteGets = 0
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname === `/api/notes/${note.id}`) noteGets++
    })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 생성' }))
    expect(await within(card).findByText(text)).toBeInTheDocument()

    const before = noteGets
    await vi.advanceTimersByTimeAsync(3_500)
    await waitFor(() => expect(noteGets).toBeGreaterThan(before))
    await vi.advanceTimersByTimeAsync(3_500)
    await waitFor(() => expect(noteGets).toBeGreaterThan(before + 1))
    expect(within(card).getByText(text)).toBeInTheDocument()
  })

  it.each([
    ['429 DAILY', () => rejectOnce('DAILY'), SUMMARY_LIMIT],
    ['그 밖 오류(500)', failOnce, FALLBACK],
  ] as const)('%s 줄은 "다시 생성"을 다시 누르면 사라진다', async (_label, arrange, text) => {
    const user = userEvent.setup()
    server.use(http.post('/api/notes/:id/summary/regenerate', async () => {
      await delay('infinite')
      return HttpResponse.json({})
    }))
    arrange()
    const note = noteWith('FAILED', { failReason: 'AI_TEMPORARY' })
    renderApp(`/notes/${note.id}`)
    const card = await summaryCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 생성' }))
    expect(await within(card).findByText(text)).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: '다시 생성' }))
    await waitFor(() => expect(within(card).queryByText(text)).toBeNull())
  })
})
