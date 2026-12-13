import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { errorResponse, MOCK_PASSWORD, MOCK_USERNAME, resetMockState } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { currentPath, renderApp } from '../test/renderApp'
import { FREE_TIER_NOTICE } from './LoginPage'

const server = setupMockServer()

beforeEach(() => {
  resetMockState({ loggedIn: false })
  setScenario('default')
  window.history.replaceState(null, '', '/')
})

async function openLogin(path = '/login', state?: unknown) {
  const user = userEvent.setup()
  const app = renderApp(path, { state })
  const button = await screen.findByRole('button', { name: '로그인' })
  // /auth/me 확인이 끝날 때까지는 로딩 상태다.
  await waitFor(() => expect(button).toBeEnabled())
  return { user, ...app, button }
}

async function submit(user: ReturnType<typeof userEvent.setup>, username: string, password: string) {
  const id = screen.getByLabelText('아이디')
  const pw = screen.getByLabelText('비밀번호')
  await user.clear(id)
  await user.type(id, username)
  await user.clear(pw)
  if (password) await user.type(pw, password)
  await user.click(screen.getByRole('button', { name: '로그인' }))
}

describe('로그인 화면 기본(DESIGN 3.1)', () => {
  it('앱 이름, 아이디·비밀번호, 전체 폭 로그인 버튼, 무료 등급 고지(문구 그대로)', async () => {
    const { button } = await openLogin()
    expect(screen.getByRole('heading', { name: 'study-note', level: 1 })).toBeInTheDocument()
    expect(screen.getByLabelText('아이디')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('type', 'password')
    expect(button).toHaveClass('w-full')
    expect(button).toBeEnabled()
    expect(screen.getByText(FREE_TIER_NOTICE)).toBeInTheDocument()
    expect(FREE_TIER_NOTICE).toBe(
      'AI 요약·퀴즈는 Gemini API 무료 등급을 씁니다. 무료 등급에 보낸 노트 내용은 구글 제품 개선에 쓰일 수 있으니 민감한 내용은 쓰지 마세요.',
    )
    expect(screen.queryByText('다시 로그인해 주세요')).not.toBeInTheDocument()
  })

  it('세션 만료로 왔으면(state.sessionExpired) "다시 로그인해 주세요" 한 줄', async () => {
    await openLogin('/login?next=%2Fnotes%2F1', { sessionExpired: true })
    expect(screen.getByText('다시 로그인해 주세요')).toBeInTheDocument()
  })

  it('이미 로그인돼 있으면 next로 보낸다', async () => {
    resetMockState({ loggedIn: true })
    const { router } = renderApp('/login?next=%2Fnotes%2F2')
    await screen.findByRole('heading', { name: '트랜잭션 전파 속성 REQUIRED vs REQUIRES_NEW', level: 1 })
    expect(currentPath(router)).toBe('/notes/2')
  })
})

describe('로그인 성공과 next 복귀', () => {
  it('성공하면 next 경로로 React Router 이동(전체 새로고침 없음)', async () => {
    const { user, router } = await openLogin('/login?next=%2Fnotes%2F3%2Fquiz%3Fa%3D1')
    await submit(user, MOCK_USERNAME, MOCK_PASSWORD)
    await screen.findByRole('heading', { name: '1 / 3', level: 1 })
    expect(currentPath(router)).toBe('/notes/3/quiz?a=1')
    // window.location은 건드리지 않는다(메모리 라우터만 움직임)
    expect(window.location.pathname).toBe('/')
  })

  it('next가 없으면 "/"(목록)', async () => {
    const { user, router } = await openLogin('/login')
    await submit(user, MOCK_USERNAME, MOCK_PASSWORD)
    await screen.findByRole('region', { name: '노트 목록' })
    expect(currentPath(router)).toBe('/')
  })

  // API.md §2 v1.1 next 검사 표: 위험한 값은 모두 "/"로
  it.each([
    ['//evil.com', '%2F%2Fevil.com'],
    ['/\\evil.com', '%2F%5Cevil.com'],
    ['https://evil.com', 'https%3A%2F%2Fevil.com'],
    ['javascript:alert(1)', 'javascript%3Aalert(1)'],
    ['/\t/evil.com', '%2F%09%2Fevil.com'],
    ['notes/1', 'notes%2F1'],
  ])('next=%s 는 거부하고 "/"로 간다', async (_raw, encoded) => {
    const { user, router } = await openLogin(`/login?next=${encoded}`)
    await submit(user, MOCK_USERNAME, MOCK_PASSWORD)
    await screen.findByRole('region', { name: '노트 목록' })
    expect(currentPath(router)).toBe('/')
  })

  it('세션 만료 → 다시 로그인 → 원래 보던 화면으로 돌아온다', async () => {
    resetMockState({ loggedIn: true })
    const { router } = renderApp('/notes/4/edit')
    await screen.findByRole('heading', { name: '노트 수정', level: 1 })
    // 세션 만료: 다음 API 호출이 401
    resetMockState({ loggedIn: false })
    window.history.replaceState(null, '', '/notes/4/edit')
    const { api } = await import('../api/client')
    await api.get('/notes/4').catch(() => undefined)
    await screen.findByText('다시 로그인해 주세요')
    expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F4%2Fedit')

    const user = userEvent.setup()
    await submit(user, MOCK_USERNAME, MOCK_PASSWORD)
    await screen.findByRole('heading', { name: '노트 수정', level: 1 })
    expect(currentPath(router)).toBe('/notes/4/edit')
  })
})

describe('로그인 중 버튼 상태', () => {
  it('요청 중에는 스피너 + 비활성, 두 번 눌러도 한 번만 보낸다', async () => {
    let calls = 0
    server.use(
      http.post('/api/auth/login', async () => {
        calls++
        await delay(200)
        return HttpResponse.json({ username: MOCK_USERNAME })
      }),
    )
    const { user, button } = await openLogin()
    await user.type(screen.getByLabelText('아이디'), 'owner')
    await user.type(screen.getByLabelText('비밀번호'), 'pw')
    await user.click(button)
    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'))
    expect(button).toBeDisabled()
    await user.click(button)
    await screen.findByRole('region', { name: '노트 목록' })
    expect(calls).toBe(1)
  })
})

describe('CSRF 쿠키 받기 전 제출 막기', () => {
  it('/auth/me 응답 전에는 로그인 버튼이 로딩(비활성)이고, Enter로도 보내지 않는다. 응답 뒤에는 켜진다', async () => {
    let releaseMe: () => void = () => {}
    const meGate = new Promise<void>((r) => (releaseMe = r))
    let loginCalls = 0
    server.use(
      http.get('/api/auth/me', async () => {
        await meGate
        return errorResponse(401, 'UNAUTHENTICATED', 'x')
      }),
      http.post('/api/auth/login', () => {
        loginCalls++
        return HttpResponse.json({ username: MOCK_USERNAME })
      }),
    )
    const user = userEvent.setup()
    renderApp('/login')
    const button = await screen.findByRole('button', { name: '로그인' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await user.type(screen.getByLabelText('아이디'), 'owner')
    await user.type(screen.getByLabelText('비밀번호'), 'pw{Enter}')
    expect(loginCalls).toBe(0)

    releaseMe()
    await waitFor(() => expect(button).toBeEnabled())
    expect(button).not.toHaveAttribute('aria-busy')
  })

  it('/auth/me가 실패해도(5xx) 끝나면 버튼은 다시 켜진다', async () => {
    server.use(http.get('/api/auth/me', () => errorResponse(500, 'INTERNAL', 'x')))
    const { createQueryClient } = await import('../api/queries')
    const queryClient = createQueryClient()
    queryClient.setDefaultOptions({ queries: { retry: false } })
    renderApp('/login', { queryClient })
    const button = await screen.findByRole('button', { name: '로그인' })
    await waitFor(() => expect(button).toBeEnabled())
  })
})

describe('로그인 실패 구분', () => {
  it('401 INVALID_CREDENTIALS: 남은 횟수 문구, 아이디 유지, 비밀번호만 비움', async () => {
    const { user, button } = await openLogin()
    await submit(user, 'owner', 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('아이디 또는 비밀번호가 맞지 않아요 (남은 시도 4회)')
    expect(screen.getByLabelText('아이디')).toHaveValue('owner')
    expect(screen.getByLabelText('비밀번호')).toHaveValue('')
    expect(screen.getByLabelText('비밀번호')).toHaveFocus()
    await waitFor(() => expect(button).toBeEnabled())

    await submit(user, 'owner', 'wrong2')
    expect(await screen.findByText('아이디 또는 비밀번호가 맞지 않아요 (남은 시도 3회)')).toBeInTheDocument()
  })

  it('429 TOO_MANY_ATTEMPTS: "{n}분 뒤에 다시 시도해 주세요", 버튼 비활성', async () => {
    const { user, button } = await openLogin()
    for (let i = 0; i < 5; i++) {
      await submit(user, 'owner', `wrong${i}`)
      await screen.findByText(/남은 시도 \d회/)
    }
    await submit(user, MOCK_USERNAME, MOCK_PASSWORD)
    expect(await screen.findByRole('alert')).toHaveTextContent('15분 뒤에 다시 시도해 주세요')
    expect(button).toBeDisabled()
    expect(screen.getByLabelText('아이디')).toHaveValue(MOCK_USERNAME)
  })

  it('차단 시간이 지나면 버튼이 다시 켜진다', async () => {
    server.use(
      http.post('/api/auth/login', () =>
        errorResponse(429, 'TOO_MANY_ATTEMPTS', 'x', { meta: { retryAfterSeconds: 1 } }),
      ),
    )
    const { user, button } = await openLogin()
    await submit(user, 'owner', 'pw')
    expect(await screen.findByText('1분 뒤에 다시 시도해 주세요')).toBeInTheDocument()
    expect(button).toBeDisabled()
    await waitFor(() => expect(button).toBeEnabled(), { timeout: 2500 })
    expect(screen.queryByText('1분 뒤에 다시 시도해 주세요')).not.toBeInTheDocument()
  })

  it('400 VALIDATION: 필드 아래 서버 문구', async () => {
    const { user } = await openLogin()
    await user.click(screen.getByRole('button', { name: '로그인' }))
    expect(await screen.findAllByText('필수 항목')).toHaveLength(2)
    expect(screen.getByLabelText('아이디')).toHaveAttribute('aria-invalid', 'true')
  })

  it('403 CSRF_INVALID: 새로고침 안내', async () => {
    server.use(http.post('/api/auth/login', () => errorResponse(403, 'CSRF_INVALID', 'x')))
    const { user } = await openLogin()
    await submit(user, 'owner', 'pw')
    expect(await screen.findByRole('alert')).toHaveTextContent('페이지를 새로고침해 주세요.')
  })
})

describe('캐시된 로그인 확인 결과', () => {
  it('예전 /me 성공이 캐시에 있어도 서버가 401이면 로그인 화면에 머문다', async () => {
    const { createQueryClient, queryKeys } = await import('../api/queries')
    const queryClient = createQueryClient()
    queryClient.setQueryData(queryKeys.me, { username: MOCK_USERNAME })
    const { router } = renderApp('/login?next=%2Fnotes%2F1', { queryClient, state: { sessionExpired: true } })
    expect(await screen.findByText('다시 로그인해 주세요')).toBeInTheDocument()
    await waitFor(() => expect(queryClient.getQueryState(queryKeys.me)?.status).toBe('error'))
    expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F1')
  })
})
