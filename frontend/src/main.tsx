import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router-dom'
import { setUnauthenticatedHandler } from './api/client'
import { createQueryClient } from './api/queries'
import { createAppRouter } from './router'
import './index.css'

/**
 * MSW는 개발 서버에서만 켠다. import.meta.env.DEV는 빌드 때 false로 바뀌어
 * 아래 동적 import가 통째로 빠지므로 운영 번들에 MSW가 들어가지 않는다.
 * 개발 중 실제 백엔드(8080 프록시)를 쓰려면 VITE_MSW=off npm run dev.
 */
async function enableMocking(): Promise<void> {
  if (!import.meta.env.DEV || import.meta.env.VITE_MSW === 'off') return
  const { startMockWorker } = await import('./mocks/browser')
  await startMockWorker()
}

async function bootstrap() {
  await enableMocking()

  const queryClient = createQueryClient()
  const router = createAppRouter()
  // 401 UNAUTHENTICATED → /login?next=<현재 경로>. 전체 새로고침 없이 라우터로 이동한다.
  setUnauthenticatedHandler((loginPath) => {
    queryClient.clear()
    void router.navigate(loginPath, { replace: true, state: { sessionExpired: true } })
  })

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
}

void bootstrap()
