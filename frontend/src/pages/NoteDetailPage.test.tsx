import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { createQueryClient } from '../api/queries'
import * as db from '../mocks/db'
import { errorResponse, resetMockState } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { currentPath, renderApp } from '../test/renderApp'
import { DELETE_DESCRIPTION, DELETED_TOAST } from './NoteDetailPage'

const server = setupMockServer()
const TITLE_4 = 'JPA 영속성 컨텍스트와 1차 캐시, 변경 감지(Dirty Checking)가 동작하는 순서 정리'

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

function noRetryClient() {
  const qc = createQueryClient()
  qc.setDefaultOptions({ queries: { retry: false } })
  return qc
}

describe('상세 표시(DESIGN 3.4)', () => {
  it('제목·태그·수정일, 요약·퀴즈 카드 자리, 마크다운 본문(코드 블록·표는 블록 안 가로 스크롤)', async () => {
    renderApp('/notes/4')
    expect(await screen.findByRole('heading', { level: 1, name: TITLE_4 })).toBeInTheDocument()
    const tags = screen.getByRole('list', { name: '태그' })
    expect(within(tags).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['JPA', 'Spring'])
    expect(within(screen.getByRole('heading', { level: 1, name: TITLE_4 }).parentElement!).getByText('어제')).toBeInTheDocument()

    const aside = screen.getByRole('complementary', { name: 'AI 요약과 퀴즈' })
    expect(within(aside).getByRole('heading', { name: 'AI 요약' })).toBeInTheDocument()
    expect(within(aside).getByRole('heading', { name: '퀴즈' })).toBeInTheDocument()

    const article = screen.getByRole('article')
    // 마크다운 렌더러는 lazy 청크라 본문은 조금 뒤에 그려진다.
    expect(await within(article).findByRole('heading', { level: 1, name: '영속성 컨텍스트' })).toBeInTheDocument()
    const pre = article.querySelector('pre')!
    expect(pre).toHaveClass('overflow-x-auto')
    expect(pre.querySelector('code')).toHaveClass('language-kotlin', 'hljs')
    expect(within(article).getByRole('table').parentElement).toHaveClass('overflow-x-auto')
  })

  it('휴대폰 순서: 제목 → 카드 → 본문(DOM 순서), PC는 grid 열로 본문 왼쪽·카드 오른쪽 320px', async () => {
    renderApp('/notes/4')
    const h1 = await screen.findByRole('heading', { level: 1, name: TITLE_4 })
    const aside = screen.getByRole('complementary')
    const article = screen.getByRole('article')
    expect(h1.compareDocumentPosition(aside) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(aside.compareDocumentPosition(article) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(aside.parentElement?.className).toContain('pc:grid-cols-[minmax(0,720px)_320px]')
    expect(aside).toHaveClass('pc:col-start-2')
  })

  it('본문 HTML은 렌더하지 않는다', async () => {
    const created = db.createNote({
      title: 'xss',
      body: '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>\n\n[a](javascript:alert(1))',
      tags: [],
    })
    renderApp(`/notes/${created.id}`)
    const article = await screen.findByRole('article')
    expect(await within(article).findByText('a')).toBeInTheDocument()
    expect(article.querySelector('img,script')).toBeNull()
    expect(article.innerHTML).not.toMatch(/javascript:|onerror/i)
  })

  it('수정 아이콘은 수정 화면으로', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/notes/4')
    await screen.findByRole('heading', { level: 1, name: TITLE_4 })
    await user.click(screen.getByRole('button', { name: '수정' }))
    expect(currentPath(router)).toBe('/notes/4/edit')
  })
})

describe('상세 오류', () => {
  it('없는 노트: "노트를 찾을 수 없어요" + 목록으로, 수정·더보기 버튼 없음', async () => {
    renderApp('/notes/999')
    expect(await screen.findByRole('alert')).toHaveTextContent('노트를 찾을 수 없어요. 삭제됐을 수 있어요.')
    expect(screen.getByRole('link', { name: '목록으로' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('button', { name: '수정' })).toBeNull()
    expect(screen.queryByRole('button', { name: '더보기' })).toBeNull()
  })

  it.each(['abc', '0', '-1', '1.5'])('잘못된 id(%s)는 요청 없이 찾을 수 없음', async (id) => {
    const seen: string[] = []
    const onReq = ({ request }: { request: Request }) => {
      seen.push(new URL(request.url).pathname)
    }
    server.events.on('request:start', onReq)
    renderApp(`/notes/${id}`)
    expect(await screen.findByRole('alert')).toHaveTextContent('노트를 찾을 수 없어요')
    server.events.removeListener('request:start', onReq)
    expect(seen.filter((p) => p.startsWith('/api/notes'))).toEqual([])
  })

  it('그 밖 오류: 문구 + 다시 시도로 복구', async () => {
    server.use(http.get('/api/notes/:id', () => errorResponse(500, 'INTERNAL', 'x')))
    const user = userEvent.setup()
    renderApp('/notes/4', { queryClient: noRetryClient() })
    expect(await screen.findByRole('alert')).toHaveTextContent('문제가 생겼어요. 다시 시도해 주세요.')
    server.resetHandlers()
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByRole('heading', { level: 1, name: TITLE_4 })).toBeInTheDocument()
  })
})

describe('삭제(확인 후)', () => {
  async function openDelete() {
    const user = userEvent.setup()
    const app = renderApp('/notes/3')
    await screen.findByRole('heading', { level: 1, name: 'N+1 문제와 fetch join' })
    await user.click(screen.getByRole('button', { name: '더보기' }))
    await user.click(screen.getByRole('button', { name: '삭제' }))
    const dialog = screen.getByRole('dialog', { name: '노트를 지울까요?' })
    return { user, dialog, ...app }
  }

  it('취소하면 지우지 않는다', async () => {
    const { user, dialog, router } = await openDelete()
    expect(dialog).toHaveAccessibleDescription(DELETE_DESCRIPTION)
    await user.click(within(dialog).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(currentPath(router)).toBe('/notes/3')
    const { api } = await import('../api/client')
    await expect(api.get('/notes/3')).resolves.toMatchObject({ id: 3 })
  })

  it('삭제하면 목록으로 가서 토스트 "노트를 지웠어요", 목록·태그 수가 갱신된다', async () => {
    const { user, dialog, router } = await openDelete()
    await user.click(within(dialog).getByRole('button', { name: '삭제' }))
    expect(await screen.findByText(DELETED_TOAST)).toBeInTheDocument()
    expect(currentPath(router)).toBe('/')
    const list = await screen.findByRole('region', { name: '노트 목록' })
    await waitFor(() => expect(within(list).getAllByRole('link')).toHaveLength(3))
    expect(within(list).queryByText('N+1 문제와 fetch join')).toBeNull()
    // PostgreSQL 태그 노트가 0개가 되어 칩이 사라진다
    await waitFor(() => expect(screen.queryByRole('button', { name: /PostgreSQL/ })).toBeNull())
    expect(router.state.location.state).toBeNull() // 새로고침해도 토스트가 다시 뜨지 않음
  })

  it('삭제 실패면 모달 안에 오류 문구, 화면은 그대로', async () => {
    server.use(http.delete('/api/notes/:id', () => errorResponse(500, 'INTERNAL', 'x')))
    const { user, dialog, router } = await openDelete()
    await user.click(within(dialog).getByRole('button', { name: '삭제' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('문제가 생겼어요. 다시 시도해 주세요.')
    expect(currentPath(router)).toBe('/notes/3')
  })

  it('이미 지워진 노트(404)면 지운 것으로 보고 목록으로', async () => {
    server.use(http.delete('/api/notes/:id', () => errorResponse(404, 'NOT_FOUND', 'x')))
    const { user, dialog, router } = await openDelete()
    await user.click(within(dialog).getByRole('button', { name: '삭제' }))
    expect(await screen.findByText(DELETED_TOAST)).toBeInTheDocument()
    expect(currentPath(router)).toBe('/')
  })
})

describe('최근 점수(lastAttempt, DESIGN 3.4)', () => {
  it('퀴즈 카드에 "최근 4/5 · 어제", 누르면 그 결과 화면', async () => {
    const { router } = renderApp('/notes/4')
    const card = await screen.findByRole('region', { name: '퀴즈' })
    const link = within(card).getByRole('link', { name: /최근 4\/5/ })
    expect(link).toHaveTextContent('최근 4/5 · 어제')
    expect(link).toHaveAttribute('href', '/notes/4/quiz/result/79')
    await userEvent.click(link)
    await waitFor(() => expect(currentPath(router)).toBe('/notes/4/quiz/result/79'))
  })

  it('시도가 없으면 최근 점수를 보이지 않는다', async () => {
    renderApp('/notes/2')
    const card = await screen.findByRole('region', { name: '퀴즈' })
    expect(within(card).queryByRole('link', { name: /최근/ })).toBeNull()
  })
})
