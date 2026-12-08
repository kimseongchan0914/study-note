import { describe, expect, it } from 'vitest'
import { loadMarkdown, preloadMarkdown } from './loadMarkdown'

describe('loadMarkdown', () => {
  it('여러 번 불러도 같은 Promise(청크 요청은 한 번)', async () => {
    const a = loadMarkdown()
    preloadMarkdown()
    preloadMarkdown()
    expect(loadMarkdown()).toBe(a)
    const mod = await a
    expect(typeof mod.Markdown).toBe('function')
  })
})
