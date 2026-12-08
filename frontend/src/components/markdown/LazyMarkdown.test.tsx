import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * lazy 로딩 자체를 확인하려고 loadMarkdown을 손으로 풀리는 Promise로 바꾼다.
 * React.lazy는 한 번 받은 컴포넌트를 모듈 안에 기억하므로 테스트마다 모듈을 새로 불러온다.
 */
let resolveLoad: (() => void) | null = null
let loadCalls = 0

beforeEach(() => {
  vi.resetModules()
  loadCalls = 0
  vi.doMock('./loadMarkdown', async () => {
    const real = await vi.importActual<typeof import('./Markdown')>('./Markdown')
    return {
      loadMarkdown: () => {
        loadCalls++
        return new Promise<typeof real>((resolve) => {
          resolveLoad = () => resolve(real)
        })
      },
      preloadMarkdown: () => undefined,
    }
  })
})

afterEach(() => {
  vi.doUnmock('./loadMarkdown')
  vi.useRealTimers()
  resolveLoad = null
})

describe('LazyMarkdown', () => {
  it('청크를 받는 동안 줄 스켈레톤(300ms 뒤), 받으면 본문으로 바뀐다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { Markdown } = await import('./LazyMarkdown')
    render(<Markdown>{'# 제목\n\n본문 글'}</Markdown>)

    expect(screen.queryByRole('status')).toBeNull() // 300ms 안에 끝나면 깜빡이지 않게
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.getByRole('status', { name: '본문 불러오는 중' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '제목' })).toBeNull()

    vi.useRealTimers()
    await act(async () => {
      resolveLoad?.()
    })
    expect(await screen.findByRole('heading', { level: 1, name: '제목' })).toBeInTheDocument()
    expect(screen.getByText('본문 글')).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: '본문 불러오는 중' })).toBeNull()
    expect(loadCalls).toBe(1)
  })
})
