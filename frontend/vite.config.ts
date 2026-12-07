/// <reference types="vitest/config" />
import { createReadStream } from 'node:fs'
import { createRequire } from 'node:module'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const require = createRequire(import.meta.url)

/**
 * 개발 서버에서만 MSW 서비스 워커 파일을 node_modules에서 바로 내준다.
 * public/에 두지 않으므로 운영 빌드(dist/)에는 워커 파일이 들어가지 않는다.
 */
function mswWorkerDevOnly(): Plugin {
  return {
    name: 'msw-worker-dev-only',
    apply: 'serve',
    configureServer(server) {
      const workerPath = require.resolve('msw/mockServiceWorker.js')
      server.middlewares.use('/mockServiceWorker.js', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript')
        res.setHeader('Service-Worker-Allowed', '/')
        createReadStream(workerPath).pipe(res)
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), mswWorkerDevOnly()],
  server: {
    port: 5173,
    proxy: {
      // VITE_MSW=off 로 MSW를 끄면 실제 백엔드(8080)로 간다. 같은 출처라 CORS 설정이 필요 없다.
      '/api': { target: 'http://localhost:8080', changeOrigin: false },
    },
  },
  build: {
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    restoreMocks: true,
  },
})
