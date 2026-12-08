import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { handleUnauthenticated, isApiError } from '../../api/client'
import { queries } from '../../api/queries'
import { loginPathFor } from '../../lib/safeNext'
import { FALLBACK_MESSAGE } from '../../lib/errors'
import { Button, Skeleton } from '../ui'

/** 로그인 화면으로 넘기는 location.state. 세션 만료로 왔을 때만 "다시 로그인해 주세요"를 보인다. */
export interface LoginLocationState {
  sessionExpired?: boolean
}

/**
 * 보호 화면 가드(ARCHITECTURE 5장). GET /api/auth/me로 로그인을 확인한다(이때 CSRF 쿠키도 받는다).
 * - 처음 확인(아직 me.data 없음): 401 → /login?next=<현재 경로>(이동은 React Router로만),
 *   그 밖 오류(네트워크·5xx)는 로그인 문제로 단정하지 않고 다시 시도 버튼.
 * - 이미 확인된 뒤(재연결·무효화 등으로 다시 부른 me): 화면(Outlet)을 내리지 않는다.
 *   401이면 다른 API와 같은 401 처리(handleUnauthenticated: 작성 중 입력 보호 가로채기 → 없으면 캐시 비우기 + 로그인 이동)를
 *   오류마다 한 번 부른다. 네트워크·5xx면 그대로 둔다(다음 요청이 알아서 처리).
 */
export function RequireAuth() {
  const location = useLocation()
  const me = useQuery(queries.me())
  const confirmedBefore = me.data !== undefined
  const lateUnauthenticated =
    confirmedBefore && me.isError && isApiError(me.error) && me.error.status === 401 ? me.errorUpdatedAt : 0
  const here = location.pathname + location.search + location.hash

  useEffect(() => {
    if (lateUnauthenticated) handleUnauthenticated(loginPathFor(here))
    // 같은 401(errorUpdatedAt)에는 한 번만. 경로만 바뀌어서 다시 부르지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lateUnauthenticated])

  if (me.isSuccess || confirmedBefore) return <Outlet />

  if (me.isError) {
    const error = me.error
    if (isApiError(error) && error.status === 401) {
      const state: LoginLocationState = { sessionExpired: false }
      return <Navigate to={loginPathFor(here)} replace state={state} />
    }
    return (
      <main className="mx-auto flex w-full max-w-content flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
        <p role="alert" className="text-body">
          {FALLBACK_MESSAGE}
        </p>
        <Button variant="secondary" loading={me.isFetching} onClick={() => void me.refetch()}>
          다시 시도
        </Button>
      </main>
    )
  }

  return (
    <main className="mx-auto w-full max-w-content px-4 pt-6">
      <Skeleton lines={3} label="로그인 확인 중" />
    </main>
  )
}
