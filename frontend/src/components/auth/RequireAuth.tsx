import { useQuery } from '@tanstack/react-query'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { isApiError } from '../../api/client'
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
 * - 401 UNAUTHENTICATED → /login?next=<현재 경로>. 이동은 React Router로만.
 *   이전에 로그인 확인이 된 적이 있으면(세션 만료) state.sessionExpired를 붙인다.
 * - 그 밖 오류(네트워크·5xx)는 로그인 문제로 단정하지 않고 다시 시도 버튼을 보인다.
 */
export function RequireAuth() {
  const location = useLocation()
  const me = useQuery(queries.me())

  if (me.isSuccess) return <Outlet />

  if (me.isError) {
    const error = me.error
    if (isApiError(error) && error.status === 401) {
      const here = location.pathname + location.search + location.hash
      const state: LoginLocationState = { sessionExpired: me.data !== undefined }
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
