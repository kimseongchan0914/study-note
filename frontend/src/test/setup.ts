import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})

// jsdom에 없는 window.scrollTo(React Router ScrollRestoration이 부름)
window.scrollTo = () => {}
