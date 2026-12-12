import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { createQueryClient, queryKeys } from '../api/queries'
import type { AiUsage } from '../api/types'
import * as db from '../mocks/db'
import { errorResponse, resetMockState } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { currentPath, renderApp } from '../test/renderApp'
import { EMPTY_MESSAGE, LOAD_FAILED_MESSAGE, WAKING_MESSAGE } from './NoteListPage'

const server = setupMockServer()

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

function noRetryClient() {
  const qc = createQueryClient()
  qc.setDefaultOptions({ queries: { retry: false } })
  return qc
}

/** 목록 카드 링크(지금 보이는 것). */
function cardLinks() {
  const list = screen.queryByRole('region', { name: '노트 목록' })
  return list ? within(list).queryAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/notes/') && a.getAttribute('href') !== '/notes/new') : []
}

/** 카드가 하나 이상 보일 때까지 기다린다. */
async function cards() {
  await waitFor(() => expect(cardLinks().length).toBeGreaterThan(0))
  return cardLinks()
}

async function expectCardCount(n: number) {
  await waitFor(() => expect(cardLinks()).toHaveLength(n))
}

const chip = (name: RegExp | string) => screen.getByRole('button', { name })

describe('목록 기본(DESIGN 3.2)', () => {
  it('최신 수정순 카드: 제목, 미리보기, 태그, 수정일(어제·N일 전·날짜), 최근 점수 배지', async () => {
    renderApp('/')
    const links = await cards()
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/notes/4', '/notes/3', '/notes/2', '/notes/1'])

    const first = links[0]
    expect(within(first).getByRole('heading', { level: 2 })).toHaveTextContent('JPA 영속성 컨텍스트와 1차 캐시')
    expect(within(first).getByText(/^영속성 컨텍스트 영속성 컨텍스트는/)).toHaveClass('line-clamp-2')
    expect(within(first).getByText('어제')).toBeInTheDocument()
    expect(within(first).getByText('최근 점수', { exact: false }).parentElement).toHaveTextContent('최근 점수 4/5')
    expect(within(within(first).getByRole('list', { name: '태그' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'JPA',
      'Spring',
    ])

    expect(within(links[1]).getByText('3일 전')).toBeInTheDocument()
    expect(within(links[2]).getByText('6일 전')).toBeInTheDocument()
    expect(within(links[2]).queryByText(/최근 점수/)).toBeNull() // 시도 없음
    expect(within(links[3]).getByText(/^\d+월 \d+일$/)).toBeInTheDocument() // 7일 넘으면 날짜
  })

  it('휴대폰 새 노트 버튼(FAB)에 마지막 카드가 가리지 않게 본문 아래 여백 96px + 안전 영역(PC는 기본)', async () => {
    renderApp('/')
    await cards()
    const main = screen.getByRole('main')
    expect(main).toHaveClass('pb-[calc(96px+env(safe-area-inset-bottom))]', 'pc:pb-12')
    expect(main).not.toHaveClass('pb-12')
  })

  it('평소에는 AI 사용량 숫자·안내를 보이지 않는다(DESIGN v0.5)', async () => {
    const { queryClient } = renderApp('/')
    await cards()
    await waitFor(() => expect(queryClient.getQueryState(queryKeys.aiUsage)?.status).toBe('success'))
    expect(screen.queryByText(/오늘 AI/)).toBeNull()
    expect(screen.queryByText(/\d+\/\d+회/)).toBeNull()
    expect(screen.queryByText(/사용량/)).toBeNull()
  })

  it('노트 카드를 누르면 상세로', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/')
    await user.click((await cards())[1])
    expect(await screen.findByRole('heading', { level: 1, name: 'N+1 문제와 fetch join' })).toBeInTheDocument()
    expect(currentPath(router)).toBe('/notes/3')
  })
})

describe('태그 칩 필터', () => {
  it('"전체" + 이름순 태그(노트 수), 고르면 ?tag=에 반영하고 그 태그 노트만', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/')
    await cards()
    const group = screen.getByRole('group', { name: '태그로 거르기' })
    await waitFor(() => expect(within(group).getAllByRole('button')).toHaveLength(4))
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['전체', 'JPA4', 'PostgreSQL1', 'Spring2'])
    expect(chip('전체')).toHaveAttribute('aria-pressed', 'true')

    await user.click(chip(/PostgreSQL/))
    await waitFor(() => expect(currentPath(router)).toBe('/?tag=PostgreSQL'))
    await expectCardCount(1)
    expect((await cards())[0]).toHaveTextContent('N+1 문제와 fetch join')
    expect(chip(/PostgreSQL/)).toHaveAttribute('aria-pressed', 'true')
    expect(chip('전체')).toHaveAttribute('aria-pressed', 'false')

    // 고른 칩을 다시 누르면 전체
    await user.click(chip(/PostgreSQL/))
    await waitFor(() => expect(currentPath(router)).toBe('/'))
    await expectCardCount(4)
  })

  it('"전체" 칩은 필터를 지운다, 뒤로 가기는 이전 필터로', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/?tag=Spring')
    await expectCardCount(2)
    await user.click(chip('전체'))
    await waitFor(() => expect(currentPath(router)).toBe('/'))
    await expectCardCount(4)
    await router.navigate(-1)
    await waitFor(() => expect(currentPath(router)).toBe('/?tag=Spring'))
    await expectCardCount(2)
  })

  it('URL 태그는 대소문자를 무시한다(?tag=jpa → JPA 칩 선택)', async () => {
    renderApp('/?tag=jpa')
    await expectCardCount(4)
    await waitFor(() => expect(chip(/JPA/)).toHaveAttribute('aria-pressed', 'true'))
  })

  it('태그 결과 없음: "<태그> 노트가 없어요" + 전체 보기', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/?tag=Kotlin')
    const list = await screen.findByRole('region', { name: '노트 목록' })
    await within(list).findByText('노트가 없어요', { exact: false })
    expect(list).toHaveTextContent('Kotlin 노트가 없어요')
    await user.click(within(list).getByRole('link', { name: '전체 보기' }))
    await waitFor(() => expect(currentPath(router)).toBe('/'))
    expect(await cards()).toHaveLength(4)
  })

  it('태그 목록을 못 불러와도 "전체"만 두고 목록은 보인다', async () => {
    server.use(http.get('/api/tags', () => errorResponse(500, 'INTERNAL', 'x')))
    renderApp('/', { queryClient: noRetryClient() })
    expect(await cards()).toHaveLength(4)
    expect(within(screen.getByRole('group', { name: '태그로 거르기' })).getAllByRole('button')).toHaveLength(1)
  })
})

describe('목록 상태', () => {
  it('빈 목록: 안내 + 새 노트 버튼', async () => {
    for (const id of [1, 2, 3, 4]) db.deleteNote(id)
    renderApp('/')
    const list = await screen.findByRole('region', { name: '노트 목록' })
    expect(await within(list).findByText(EMPTY_MESSAGE)).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: '새 노트' })).toHaveAttribute('href', '/notes/new')
  })

  it('불러오기 실패: 문구 + 다시 시도로 복구', async () => {
    server.use(http.get('/api/notes', () => errorResponse(500, 'INTERNAL', 'x')))
    const user = userEvent.setup()
    renderApp('/', { queryClient: noRetryClient() })
    expect(await screen.findByRole('alert')).toHaveTextContent(LOAD_FAILED_MESSAGE)
    server.resetHandlers()
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await cards()).toHaveLength(4)
  })

  it('로딩: 카드 스켈레톤 3개(300ms 뒤), 3초 넘으면 "서버를 깨우는 중" 안내', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    server.use(
      http.get('/api/notes', async () => {
        await gate
        return HttpResponse.json({ items: [], page: 0, size: 20, totalItems: 0, hasNext: false })
      }),
    )
    renderApp('/')
    const list = await screen.findByRole('region', { name: '노트 목록' })
    await waitFor(() => expect(within(list).getAllByRole('status', { name: '불러오는 중' })).toHaveLength(3))
    expect(screen.queryByText(WAKING_MESSAGE)).toBeNull()
    expect(await screen.findByText(WAKING_MESSAGE, undefined, { timeout: 4000 })).toBeInTheDocument()
    release()
    expect(await screen.findByText(EMPTY_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByText(WAKING_MESSAGE)).toBeNull()
  }, 10_000)

  it('3초 안에 오면 "서버를 깨우는 중"은 나오지 않는다', async () => {
    server.use(
      http.get('/api/notes', async () => {
        await delay(500)
        return HttpResponse.json({ items: [], page: 0, size: 20, totalItems: 0, hasNext: false })
      }),
    )
    renderApp('/')
    expect(await screen.findByText(EMPTY_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByText(WAKING_MESSAGE)).toBeNull()
  })
})

describe('더 보기(페이지 나누기)', () => {
  it('20개씩, "더 보기"로 다음 페이지를 이어 붙이고 마지막이면 버튼이 없다', async () => {
    for (let i = 0; i < 21; i++) db.createNote({ title: `추가 노트 ${i}`, body: '본문', tags: [] })
    const pages: string[] = []
    server.events.on('request:start', ({ request }) => {
      const u = new URL(request.url)
      if (u.pathname === '/api/notes') pages.push(u.search)
    })
    const user = userEvent.setup()
    renderApp('/')
    await expectCardCount(20)
    await user.click(screen.getByRole('button', { name: '더 보기' }))
    await expectCardCount(25)
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull()
    expect(pages).toEqual(['?page=0&size=20', '?page=1&size=20'])
    server.events.removeAllListeners('request:start')
  })

  it('4개뿐이면 "더 보기"가 없다', async () => {
    renderApp('/')
    await cards()
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull()
  })
})

describe('AI 한도 표시', () => {
  it('blocked: 사용량 줄 대신 경고 톤 한도 배너(시각은 resetAt 한국 시간)', async () => {
    setScenario('limited')
    renderApp('/')
    const banner = await screen.findByText(/오늘 AI 사용량을 다 썼어요/)
    expect(banner.closest('[role="status"]')).toHaveClass('bg-warning-soft')
    expect(banner).toHaveTextContent(
      '오늘 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요. 노트 쓰기와 퀴즈 풀기는 계속 돼요.',
    )
    expect(screen.queryByText(/\d+\/\d+회/)).toBeNull()
    expect(await cards()).toHaveLength(4) // 목록은 그대로 쓴다
  })

  const usage = (patch: Partial<AiUsage>): AiUsage => ({
    used: 12,
    limit: 20,
    regenUsed: 2,
    regenLimit: 5,
    resetAt: '2026-12-08T08:00:00Z',
    blocked: false,
    summaryBlocked: false,
    quizBlocked: false,
    blockedReason: null,
    ...patch,
  })

  it.each([
    [{ quizBlocked: true, blockedReason: 'PROVIDER' as const }, '오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.'],
    [{ summaryBlocked: true, blockedReason: 'PROVIDER' as const }, '오늘 요약에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.'],
  ])('한쪽만 막힘: 배너 없이 경고 색 작은 줄(숫자 없음) %o', async (patch, text) => {
    server.use(http.get('/api/ai/usage', () => HttpResponse.json(usage(patch))))
    renderApp('/')
    expect(await screen.findByText(text)).toHaveClass('text-warning')
    expect(screen.queryByText(/오늘 AI 사용량을 다 썼어요/)).toBeNull()
    expect(screen.queryByText(/12\s*\/\s*20|20회/)).toBeNull() // 날짜 "12월 3일"과 겹치지 않게 사용량 모양만
  })

  it('사용량을 못 불러오면 줄을 숨기고 목록은 보인다', async () => {
    server.use(http.get('/api/ai/usage', () => errorResponse(500, 'INTERNAL', 'x')))
    renderApp('/', { queryClient: noRetryClient() })
    expect(await cards()).toHaveLength(4)
    expect(screen.queryByText(/오늘 AI/)).toBeNull()
  })
})
