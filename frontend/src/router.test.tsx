import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { createQueryClient } from './api/queries'
import { errorResponse, resetMockState } from './mocks/handlers'
import { setScenario } from './mocks/scenario'
import { setupMockServer } from './test/mockServer'
import { currentPath, renderApp } from './test/renderApp'

const server = setupMockServer()

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

describe('라우트(DESIGN 2장) — 로그인 상태', () => {
  it('/notes/3/quiz → 퀴즈 풀이(1 / 3)', async () => {
    renderApp('/notes/3/quiz')
    expect(await screen.findByRole('heading', { name: '1 / 3', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup')).toBeInTheDocument()
  })

  it('/notes/3/quiz/result/78 → 결과(점수)', async () => {
    renderApp('/notes/3/quiz/result/78')
    expect(await screen.findByRole('heading', { name: '결과', level: 1 })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: '점수' })).toHaveTextContent('3 / 3')
  })

  it('/notes/new → 새 노트, /notes/3/edit → 노트 수정(내용 채움)', async () => {
    const { router } = renderApp('/notes/new')
    expect(await screen.findByRole('heading', { name: '새 노트', level: 1 })).toBeInTheDocument()
    await router.navigate('/notes/3/edit')
    expect(await screen.findByRole('heading', { name: '노트 수정', level: 1 })).toBeInTheDocument()
    expect(await screen.findByDisplayValue('N+1 문제와 fetch join')).toBeInTheDocument()
  })

  it('/ → 목록, /notes/3 → 상세', async () => {
    const { router } = renderApp('/')
    expect(await screen.findByRole('region', { name: '노트 목록' })).toBeInTheDocument()
    await router.navigate('/notes/3')
    expect(await screen.findByRole('heading', { name: 'N+1 문제와 fetch join', level: 1 })).toBeInTheDocument()
  })

  it('/login은 가드 밖이다(미로그인이어도 로그인 화면)', async () => {
    resetMockState({ loggedIn: false })
    renderApp('/login')
    expect(await screen.findByRole('button', { name: '로그인' })).toBeInTheDocument()
  })

  it('없는 경로는 찾을 수 없음', async () => {
    renderApp('/nope')
    expect(await screen.findByRole('heading', { name: '페이지를 찾을 수 없어요' })).toBeInTheDocument()
  })

  it('목록 상단 바: 앱 이름, 메뉴, 새 노트(휴대폰 FAB와 PC 버튼 모두 링크)', async () => {
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'study-note', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '메뉴' })).toBeInTheDocument()
    const links = screen.getAllByRole('link', { name: '새 노트' })
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/notes/new', '/notes/new'])
  })
})

describe('RequireAuth 가드', () => {
  it('앱 시작 시 GET /api/auth/me로 확인하고 CSRF 쿠키를 받는다', async () => {
    const seen: string[] = []
    const onRequest = ({ request }: { request: Request }) => {
      seen.push(`${request.method} ${new URL(request.url).pathname}`)
    }
    server.events.on('request:start', onRequest)
    renderApp('/')
    await screen.findByRole('region', { name: '노트 목록' })
    server.events.removeListener('request:start', onRequest)
    expect(seen[0]).toBe('GET /api/auth/me')
    expect(document.cookie).toMatch(/XSRF-TOKEN=/)
  })

  it('미로그인으로 보호 화면에 오면 /login?next=<현재 경로>로 간다(세션 만료 문구 없음)', async () => {
    resetMockState({ loggedIn: false })
    const { router } = renderApp('/notes/3/quiz?x=1')
    await screen.findByRole('button', { name: '로그인' })
    expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F3%2Fquiz%3Fx%3D1')
    expect(screen.queryByText('다시 로그인해 주세요')).not.toBeInTheDocument()
  })

  it('"/"에서는 next 없이 /login', async () => {
    resetMockState({ loggedIn: false })
    const { router } = renderApp('/')
    await screen.findByRole('button', { name: '로그인' })
    expect(currentPath(router)).toBe('/login')
  })

  it('확인 중에는 화면을 그리지 않는다(보호 화면 내용이 새지 않음)', async () => {
    renderApp('/notes/3')
    expect(screen.queryByRole('heading', { name: 'N+1 문제와 fetch join', level: 1 })).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'N+1 문제와 fetch join', level: 1 })).toBeInTheDocument()
  })

  it('/me가 5xx면 로그인으로 보내지 않고 다시 시도를 보인다', async () => {
    server.use(http.get('/api/auth/me', () => errorResponse(500, 'INTERNAL', 'x')))
    const queryClient = createQueryClient()
    queryClient.setDefaultOptions({ queries: { retry: false } }) // 5xx 재시도 대기 생략
    const { router } = renderApp('/notes/3', { queryClient })
    expect(await screen.findByRole('alert')).toHaveTextContent('문제가 생겼어요. 다시 시도해 주세요.')
    expect(currentPath(router)).toBe('/notes/3')
    server.resetHandlers()
    screen.getByRole('button', { name: '다시 시도' }).click()
    expect(await screen.findByRole('heading', { name: 'N+1 문제와 fetch join', level: 1 })).toBeInTheDocument()
  })

  it('사용 중 세션이 만료(API 401)되면 /login?next=…으로 가고 "다시 로그인해 주세요"를 보인다', async () => {
    const { router } = renderApp('/notes/3')
    await screen.findByRole('heading', { name: 'N+1 문제와 fetch join', level: 1 })
    resetMockState({ loggedIn: false })
    window.history.replaceState(null, '', '/notes/3') // client.ts는 브라우저 주소로 next를 만든다
    // 화면이 부르는 아무 API나 401을 받은 상황(client.ts → 처리기 → navigate)
    const { api } = await import('./api/client')
    await api.get('/notes/3').catch(() => undefined)
    await screen.findByText('다시 로그인해 주세요')
    expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F3')
  })
})

describe('로그아웃', () => {
  it('메뉴 → 로그아웃: POST /api/auth/logout 후 로그인 화면, 보호 화면은 다시 막힌다', async () => {
    const { router } = renderApp('/')
    ;(await screen.findByRole('button', { name: '메뉴' })).click()
    ;(await screen.findByRole('button', { name: '로그아웃' })).click()
    await screen.findByRole('button', { name: '로그인' })
    expect(currentPath(router)).toBe('/login')
    await router.navigate('/notes/1')
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F1'), { timeout: 3000 })
  })

  it('로그아웃 뒤 늦게 도착한 401(로그아웃 전에 보낸 요청)로 "다시 로그인해 주세요"를 띄우지 않는다', async () => {
    const { router } = renderApp('/')
    ;(await screen.findByRole('button', { name: '메뉴' })).click()
    // 로그아웃 전에 보낸 요청: 응답이 로그아웃이 끝난 뒤 401로 온다.
    let releaseLate!: () => void
    const lateGate = new Promise<void>((r) => (releaseLate = r))
    server.use(
      http.get('/api/tags', async () => {
        await lateGate
        return errorResponse(401, 'UNAUTHENTICATED', '로그인이 필요합니다.')
      }),
    )
    const { api } = await import('./api/client')
    const late = api.get('/tags').catch((e: unknown) => e)
    ;(await screen.findByRole('button', { name: '로그아웃' })).click()
    await screen.findByRole('button', { name: '로그인' })
    expect(currentPath(router)).toBe('/login')

    window.history.replaceState(null, '', '/notes/1') // 메모리 라우터라 브라우저 주소로는 막을 수 없는 상황을 만든다
    releaseLate()
    expect(await late).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
    await new Promise((r) => setTimeout(r, 50))
    expect(currentPath(router)).toBe('/login')
    expect(screen.queryByText('다시 로그인해 주세요')).not.toBeInTheDocument()
    window.history.replaceState(null, '', '/')
  })

  it('로그아웃 POST가 실패하고 세션이 살아 있으면 앱으로 돌아오고, 그 뒤 401은 다시 만료로 처리한다', async () => {
    server.use(http.post('/api/auth/logout', () => HttpResponse.error()))
    const { router } = renderApp('/')
    const visited: string[] = []
    router.subscribe((st) => visited.push(st.location.pathname))
    ;(await screen.findByRole('button', { name: '메뉴' })).click()
    ;(await screen.findByRole('button', { name: '로그아웃' })).click()
    // /login으로 갔다가, 로그인 확인(me)이 200이라 목록으로 돌아온다
    await waitFor(() => expect(visited).toContain('/login'), { timeout: 3000 })
    await waitFor(() => expect(currentPath(router)).toBe('/'), { timeout: 3000 })
    await screen.findByRole('button', { name: '메뉴' })

    resetMockState({ loggedIn: false })
    window.history.replaceState(null, '', '/notes/3')
    const { api } = await import('./api/client')
    await api.get('/notes/3').catch(() => undefined)
    await screen.findByText('다시 로그인해 주세요', undefined, { timeout: 3000 })
    expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F3')
    window.history.replaceState(null, '', '/')
  })
})

