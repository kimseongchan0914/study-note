import { MutationObserver, QueryObserver } from '@tanstack/react-query'
import { http } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { resetMockState, errorResponse } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { api, ApiError } from './client'
import { createQueryClient, isAiUsageLimitError, queries } from './queries'

const server = setupMockServer()

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

describe('isAiUsageLimitError', () => {
  const err = (reason?: string) =>
    new ApiError({ status: 429, code: 'AI_LIMIT_REACHED', message: 'x', meta: reason ? { reason: reason as 'DAILY' } : null })
  it('DAILY·PROVIDER(·reason 없음)는 true, REGEN과 다른 오류는 false', () => {
    expect(isAiUsageLimitError(err('DAILY'))).toBe(true)
    expect(isAiUsageLimitError(err('PROVIDER'))).toBe(true)
    expect(isAiUsageLimitError(err())).toBe(true)
    expect(isAiUsageLimitError(err('REGEN'))).toBe(false)
    expect(isAiUsageLimitError(new ApiError({ status: 500, code: 'INTERNAL', message: 'x' }))).toBe(false)
    expect(isAiUsageLimitError(new Error('x'))).toBe(false)
  })
})

describe('429 AI_LIMIT_REACHED 뒤 usage 다시 읽기(DESIGN v0.5 4장)', () => {
  async function run(scenarioSetup: () => void) {
    let usageCalls = 0
    server.events.on('request:start', ({ request }) => {
      if (new URL(request.url).pathname === '/api/ai/usage') usageCalls++
    })
    await api.get('/auth/me') // CSRF 쿠키 받기
    const qc = createQueryClient()
    const usage = new QueryObserver(qc, queries.aiUsage())
    const unsubscribe = usage.subscribe(() => undefined)
    await usage.refetch()
    expect(usageCalls).toBe(1)
    scenarioSetup()
    const regen = new MutationObserver(qc, { mutationFn: () => api.post('/notes/4/summary/regenerate') })
    const error = await regen.mutate().then(
      () => null,
      (e: unknown) => e,
    )
    expect(error).toMatchObject({ code: 'AI_LIMIT_REACHED' })
    await new Promise((r) => setTimeout(r, 50))
    unsubscribe()
    server.events.removeAllListeners('request:start')
    return usageCalls
  }

  it('DAILY로 막히면 usage를 다시 요청한다', async () => {
    expect(await run(() => setScenario('limited'))).toBe(2)
  })

  it('REGEN이면 다시 요청하지 않는다', async () => {
    expect(
      await run(() =>
        server.use(
          http.post('/api/notes/:id/summary/regenerate', () =>
            errorResponse(429, 'AI_LIMIT_REACHED', 'x', { meta: { reason: 'REGEN', resetAt: '2026-12-08T08:00:00Z' } }),
          ),
        ),
      ),
    ).toBe(1)
  })
})
