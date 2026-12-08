/**
 * 마크다운 렌더러 청크(react-markdown·remark-gfm·rehype-sanitize·rehype-highlight·구문 강조 문법)를 받는다.
 * 초기 번들에서 빼려고 동적 import로만 부른다. 같은 Promise를 돌려주므로 여러 번 불러도 요청은 한 번이다.
 * 실패하면 기억을 지워 다음 호출에서 다시 시도한다(일시적 네트워크 오류 대비).
 */
let pending: Promise<typeof import('./Markdown')> | null = null

export function loadMarkdown(): Promise<typeof import('./Markdown')> {
  if (!pending) {
    pending = import('./Markdown').catch((e: unknown) => {
      pending = null
      throw e
    })
  }
  return pending
}

/** 목록 카드에 마우스를 올리거나 터치할 때 미리 받아 둔다. 실패는 무시(실제로 그릴 때 다시 시도). */
export function preloadMarkdown(): void {
  loadMarkdown().catch(() => undefined)
}
