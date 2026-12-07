import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// 부하가 있는 CI에서도 흔들리지 않게 findBy·waitFor 기본 대기를 늘린다(기본 1초).
configure({ asyncUtilTimeout: 3000 })

afterEach(() => {
  cleanup()
})

// jsdom에 없는 window.scrollTo(React Router ScrollRestoration이 부름)
window.scrollTo = () => {}
