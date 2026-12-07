import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { handlers } from '../mocks/handlers'

/**
 * 테스트 파일에서 불러 쓰는 MSW node 서버.
 * MSW는 응답 Set-Cookie를 자기 저장소에만 두므로, 브라우저처럼 document.cookie에도 넣어
 * client.ts가 쿠키에서 XSRF-TOKEN을 읽을 수 있게 한다(저장소와 document 값이 항상 같게 유지).
 */
export function setupMockServer() {
  const server = setupServer(...handlers)
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' })
    server.events.on('response:mocked', ({ response }) => {
      const setCookie = response.headers.get('Set-Cookie')
      if (setCookie) document.cookie = setCookie
    })
  })
  afterEach(() => server.resetHandlers())
  afterAll(() => {
    server.events.removeAllListeners()
    server.close()
  })
  return server
}
