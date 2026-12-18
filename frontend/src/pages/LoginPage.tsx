import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api, endLogout, isApiError } from '../api/client'
import { queries, queryKeys } from '../api/queries'
import type { LoginRequest, Me } from '../api/types'
import type { LoginLocationState } from '../components/auth/RequireAuth'
import { Page } from '../components/layout/Page'
import { Banner, Button, TextField } from '../components/ui'
import { describeError } from '../lib/errors'
import { safeNext } from '../lib/safeNext'

/** 무료 등급 데이터 고지(DESIGN 3.1, PRD 4장). 문구는 DESIGN 그대로. */
export const FREE_TIER_NOTICE =
  'AI 요약·퀴즈는 Gemini API 무료 등급을 씁니다. 무료 등급에 보낸 노트 내용은 구글 제품 개선에 쓰일 수 있으니 민감한 내용은 쓰지 마세요.'

export const SESSION_EXPIRED_MESSAGE = '다시 로그인해 주세요'

/**
 * 로그인(DESIGN 3.1).
 * - 들어오면 GET /api/auth/me로 CSRF 쿠키를 받는다. 이미 로그인돼 있으면 next로 보낸다.
 * - 성공: next 검사(lib/safeNext) 후 React Router navigate로만 이동(window.location 금지).
 * - 401 INVALID_CREDENTIALS: 남은 횟수 안내, 아이디 유지, 비밀번호만 비움.
 * - 429 TOO_MANY_ATTEMPTS: "{n}분 뒤에 다시 시도해 주세요", 그동안 버튼 비활성.
 */
export function LoginPage() {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const target = safeNext(params.get('next'))
  const sessionExpired = (location.state as LoginLocationState | null)?.sessionExpired === true

  const me = useQuery({ ...queries.me(), staleTime: 0 })

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [lockedUntil, setLockedUntil] = useState<number | null>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  // 차단 시간이 지나면 버튼을 다시 켠다.
  useEffect(() => {
    if (lockedUntil === null) return
    const t = window.setTimeout(() => {
      setLockedUntil(null)
      setError(null)
    }, Math.max(0, lockedUntil - Date.now()))
    return () => window.clearTimeout(t)
  }, [lockedUntil])

  const login = useMutation({
    mutationFn: (body: LoginRequest) => api.post<Me>('/auth/login', body),
    onSuccess: (user) => {
      // 이전 세션의 캐시를 지우고 로그인 확인 결과를 넣어 가드가 바로 통과하게 한다.
      endLogout()
      queryClient.clear()
      queryClient.setQueryData(queryKeys.me, user)
      navigate(target, { replace: true })
    },
    onError: (e) => {
      setError(e)
      if (!isApiError(e)) return
      if (e.code === 'INVALID_CREDENTIALS') {
        setPassword('')
        passwordRef.current?.focus()
      } else if (e.code === 'TOO_MANY_ATTEMPTS') {
        const sec = typeof e.meta?.retryAfterSeconds === 'number' ? e.meta.retryAfterSeconds : 60
        setLockedUntil(Date.now() + sec * 1000)
      }
    },
  })

  // 이미 로그인된 상태로 /login에 오면 next로 보낸다. 캐시된 예전 결과가 아니라 방금 확인한 결과로만 판단한다.
  if (me.isSuccess && !me.isFetching && !login.isPending && !login.isSuccess) {
    return <Navigate to={target} replace />
  }

  const locked = lockedUntil !== null
  // /auth/me가 끝나야 CSRF 쿠키가 생긴다. 그 전에 제출하면 403 CSRF_INVALID가 나므로 확인 중에는 버튼을 로딩 상태로 둔다.
  const checking = me.isFetching
  const described = error ? describeError(error) : null
  const fieldErrors = described?.fields ?? null

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (login.isPending || locked || checking) return
    setError(null)
    login.mutate({ username: username.trim(), password })
  }

  return (
    <Page className="flex flex-1 flex-col justify-center">
      <div className="mx-auto w-full max-w-[400px]">
        <div className="mb-8 text-center">
          <div
            aria-hidden="true"
            className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-[14px] bg-primary text-[26px] text-white"
          >
            ✎
          </div>
          <h1 className="text-title">study-note</h1>
          <p className="text-small text-text-muted">쓰고, 바로 확인하는 공부 노트</p>
        </div>

        {sessionExpired && (
          <Banner tone="warning" className="mb-4">
            {SESSION_EXPIRED_MESSAGE}
          </Banner>
        )}

        <form onSubmit={onSubmit} noValidate aria-label="로그인">
          <TextField
            label="아이디"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            error={fieldErrors?.username}
          />
          <TextField
            ref={passwordRef}
            className="mt-4"
            label="비밀번호"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="비밀번호"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors?.password}
          />

          {described?.message && (
            <Banner tone="danger" className="mt-4">
              {described.message}
            </Banner>
          )}

          <Button
            type="submit"
            size="lg"
            block
            className="mt-6"
            loading={login.isPending || checking}
            disabled={locked}
          >
            로그인
          </Button>
        </form>

        <Banner tone="info" className="mt-6 break-keep text-[12px] leading-[18px]">
          {FREE_TIER_NOTICE}
        </Banner>
      </div>
    </Page>
  )
}
