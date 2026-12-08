import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// 부하가 있는 CI에서도 흔들리지 않게 findBy·waitFor 기본 대기를 늘린다(기본 1초).
configure({ asyncUtilTimeout: 3000 })

afterEach(() => {
  cleanup()
  // jsdom 주소는 테스트 사이에 이어진다. client.ts는 401 때 이 주소로 next를 만들므로,
  // 앞 테스트가 남긴 경로·쿼리(예: replaceState('/notes/3'))가 다음 테스트로 새지 않게 "/"로 되돌린다.
  window.history.replaceState(null, '', '/')
})

// jsdom에 없는 window.scrollTo(React Router ScrollRestoration이 부름)
window.scrollTo = () => {}
