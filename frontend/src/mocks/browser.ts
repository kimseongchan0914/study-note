import { setupWorker } from 'msw/browser'
import { handlers } from './handlers'
import { initScenario } from './scenario'

/** 개발 모드에서만 main.tsx가 동적으로 불러온다. */
export async function startMockWorker(): Promise<void> {
  const scenario = initScenario(window.location.search)
  const worker = setupWorker(...handlers)
  await worker.start({
    serviceWorker: { url: '/mockServiceWorker.js' },
    // /api 밖 요청(Vite 모듈, 글꼴 CSS)은 그대로 통과시킨다.
    onUnhandledRequest(request, print) {
      if (new URL(request.url).pathname.startsWith('/api/')) print.warning()
    },
    quiet: true,
  })
  console.info(`[MSW] 목 API 켜짐 · 시나리오: ${scenario} (바꾸기: ?mock=limited|failed|stale|slow|summary-blocked|quiz-blocked|quiz-new|quiz-generating|…|default, 목록은 mocks/scenario.ts)`)
}
