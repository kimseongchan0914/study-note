import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { setUnauthenticatedHandler } from '../api/client'
import { createQueryClient } from '../api/queries'
import { routes } from '../router'

/**
 * 실제 라우트 + QueryClient로 앱을 그린다. main.tsx와 같게 401 처리기를 라우터 navigate로 끼운다.
 * 목 API(MSW node 서버)는 각 테스트 파일이 켠다.
 */
export function renderApp(path: string, opts: { queryClient?: QueryClient; state?: unknown } = {}) {
  const queryClient = opts.queryClient ?? createQueryClient()
  const router = createMemoryRouter(routes, { initialEntries: [{ pathname: path.split(/[?#]/)[0], search: searchOf(path), hash: hashOf(path), state: opts.state }] })
  setUnauthenticatedHandler((loginPath) => {
    queryClient.clear()
    void router.navigate(loginPath, { replace: true, state: { sessionExpired: true } })
  })
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { ...utils, router, queryClient }
}

function searchOf(path: string): string {
  const m = path.match(/\?[^#]*/)
  return m ? m[0] : ''
}
function hashOf(path: string): string {
  const i = path.indexOf('#')
  return i >= 0 ? path.slice(i) : ''
}

/** 라우터의 현재 경로(pathname+search+hash) */
export function currentPath(router: ReturnType<typeof createMemoryRouter>): string {
  const { pathname, search, hash } = router.state.location
  return pathname + search + hash
}
