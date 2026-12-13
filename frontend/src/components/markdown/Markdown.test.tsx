import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Markdown } from './Markdown'

function renderMd(md: string) {
  const { container } = render(<Markdown>{md}</Markdown>)
  return container.querySelector('.md') as HTMLElement
}

afterEach(() => {
  delete (window as unknown as { __xss?: unknown }).__xss
})

describe('Markdown 기본 표시(DESIGN 8장)', () => {
  it('제목·목록·강조·인라인 코드', () => {
    const root = renderMd('# 제목\n\n- 하나\n- **둘**\n\n`code`')
    expect(screen.getByRole('heading', { level: 1, name: '제목' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(root.querySelector('strong')).toHaveTextContent('둘')
    expect(root.querySelector('p > code')).toHaveTextContent('code')
  })

  it('GFM 표는 가로 스크롤 div로 감싼다', () => {
    const root = renderMd('| a | b |\n|---|---|\n| 1 | 2 |')
    const table = screen.getByRole('table')
    expect(table.parentElement).toHaveClass('md-table', 'overflow-x-auto')
    expect(root.querySelectorAll('th')).toHaveLength(2)
  })

  it('GFM 체크박스·취소선', () => {
    const root = renderMd('- [x] 끝\n- [ ] 남음\n\n~~지움~~')
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).toBeChecked()
    expect(boxes[0]).toBeDisabled()
    expect(root.querySelector('del')).toHaveTextContent('지움')
  })

  it('코드 블록: 가로 스크롤 pre + 언어 이름 + 등록한 언어는 강조', () => {
    const root = renderMd('```kotlin\nfun main() { val x = "hi" }\n```')
    const pre = root.querySelector('pre')!
    expect(pre).toHaveClass('overflow-x-auto')
    expect(pre.parentElement).toHaveClass('md-code')
    expect(root.querySelector('.md-code-lang')).toHaveTextContent('kotlin')
    const code = pre.querySelector('code')!
    expect(code).toHaveClass('hljs', 'language-kotlin')
    expect(code.querySelector('.hljs-keyword')).toHaveTextContent('fun')
    expect(code.querySelector('.hljs-string')).toHaveTextContent('"hi"')
  })

  it.each(['java', 'sql', 'yaml', 'json', 'bash', 'typescript', 'kt', 'ts', 'sh', 'yml'])('등록한 언어(별칭 포함) %s 는 강조', (lang) => {
    const root = renderMd('```' + lang + '\nselect 1 -- "x" true\n```')
    expect(root.querySelector('code')).toHaveClass('hljs')
  })

  it('등록하지 않은 언어는 강조하지 않고 글자 그대로', () => {
    const root = renderMd('```python\ndef f(): return 1\n```')
    const code = root.querySelector('code')!
    expect(code).toHaveTextContent('def f(): return 1')
    expect(code.querySelector('[class^="hljs-"]')).toBeNull()
    expect(root.querySelector('.md-code-lang')).toHaveTextContent('python')
  })

  it('언어 없는 코드 블록은 추측하지 않는다(언어 이름 없음)', () => {
    const root = renderMd('```\nplain text\n```')
    expect(root.querySelector('code')).not.toHaveClass('hljs')
    expect(root.querySelector('.md-code-lang')).toBeNull()
  })

  it('링크는 새 창 + rel="noopener noreferrer"', () => {
    renderMd('[스프링](https://spring.io) 그리고 https://example.com/auto')
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(2)
    for (const a of links) {
      expect(a).toHaveAttribute('target', '_blank')
      expect(a).toHaveAttribute('rel', 'noopener noreferrer')
    }
    expect(links[0]).toHaveAttribute('href', 'https://spring.io')
  })
})

describe('Markdown XSS 방어(rehype-sanitize, rehype-raw 없음)', () => {
  it('<script>는 렌더하지도 실행하지도 않는다', () => {
    const root = renderMd('앞\n\n<script>window.__xss = 1</script>\n\n뒤')
    expect(root.querySelector('script')).toBeNull()
    expect((window as unknown as { __xss?: unknown }).__xss).toBeUndefined()
    expect(root).toHaveTextContent('앞')
    expect(root).toHaveTextContent('뒤')
  })

  it('원본 HTML 태그(img onerror, iframe, style, 인라인 이벤트)는 요소로 만들지 않는다', () => {
    const spy = vi.fn()
    ;(window as unknown as { __xss?: unknown }).__xss = spy
    const root = renderMd(
      [
        '<img src="x" onerror="window.__xss()">',
        '<iframe src="https://evil.example"></iframe>',
        '<style>body{display:none}</style>',
        '<div onclick="window.__xss()">클릭</div>',
        '<a href="javascript:window.__xss()">html 링크</a>',
        '<svg onload="window.__xss()"></svg>',
      ].join('\n\n'),
    )
    for (const tag of ['img', 'iframe', 'style', 'svg', 'a']) expect(root.querySelector(tag)).toBeNull()
    expect(root.querySelector('[onerror],[onclick],[onload],[style]')).toBeNull()
    expect(root.innerHTML).not.toMatch(/onerror|onclick|onload/i)
    expect(spy).not.toHaveBeenCalled()
  })

  it.each([
    ['javascript:alert(1)'],
    ['JaVaScRiPt:alert(1)'],
    ['vbscript:msgbox(1)'],
    ['data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='],
  ])('위험한 링크 주소 %s 는 href를 남기지 않는다', (href) => {
    const root = renderMd(`[눌러](${href})`)
    const a = root.querySelector('a')
    expect(a?.getAttribute('href') ?? '').not.toMatch(/^(javascript|vbscript|data):/i)
    expect(root.innerHTML).not.toMatch(/javascript:|vbscript:|data:text/i)
  })

  it('마크다운 이미지의 javascript: 주소도 지운다', () => {
    const root = renderMd('![x](javascript:alert(1))')
    expect(root.querySelector('img')?.getAttribute('src') ?? '').not.toMatch(/javascript:/i)
  })

  it('코드 블록 안 HTML은 글자로만 보인다', () => {
    const root = renderMd('```html\n<script>window.__xss=1</script>\n```')
    expect(root.querySelector('script')).toBeNull()
    expect(root.querySelector('code')).toHaveTextContent('<script>window.__xss=1</script>')
  })

  it('id는 user-content- 접두사로 바꿔 페이지 요소와 겹치지 않게 한다(DOM clobbering 방지)', () => {
    const root = renderMd('각주[^1]\n\n[^1]: 설명')
    for (const el of root.querySelectorAll('[id]')) expect(el.id).toMatch(/^user-content-/)
  })
})

describe('외부 이미지 박스(Chloe 확정)', () => {
  it('img를 그리지 않고 "🖼 이미지: {alt} · 원본 열기" 박스, 원본 열기는 새 창 링크', () => {
    const root = renderMd('앞 ![구조도](https://example.com/a.png) 뒤')
    expect(root.querySelector('img')).toBeNull()
    const box = root.querySelector('.md-img')!
    expect(box).toHaveTextContent('🖼 이미지: 구조도 · 원본 열기')
    expect(box.querySelector('.text-text-muted')).toHaveTextContent('구조도')
    const link = screen.getByRole('link', { name: '원본 열기' })
    expect(link).toHaveAttribute('href', 'https://example.com/a.png')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('alt가 없으면 "🖼 이미지 · 원본 열기"', () => {
    const root = renderMd('![](http://example.com/b.png)')
    expect(root.querySelector('.md-img')).toHaveTextContent(/^🖼 이미지 · 원본 열기$/)
    expect(root.querySelector('.md-img .text-text-muted')).toBeNull()
  })

  it.each([
    ['javascript:alert(1)'],
    ['JaVaScRiPt:alert(1)'],
    ['data:image/png;base64,AAAA'],
    ['vbscript:msgbox(1)'],
    ['/relative.png'],
  ])('위험하거나 절대 주소가 아닌 src %s 는 링크를 만들지 않는다', (src) => {
    const root = renderMd(`![그림](${src})`)
    expect(root.querySelector('img')).toBeNull()
    expect(root.querySelector('.md-img')).toHaveTextContent(/^🖼 이미지: 그림$/)
    expect(root.querySelector('a')).toBeNull()
    expect(root.innerHTML).not.toMatch(/javascript:|vbscript:|data:image/i)
  })

  it('원본 HTML <img>는 여전히 버린다(박스도 만들지 않음)', () => {
    const root = renderMd('<img src="https://example.com/x.png" alt="x">')
    expect(root.querySelector('img')).toBeNull()
    expect(root.querySelector('.md-img')).toBeNull()
  })
})

describe('safeImageHref', () => {
  it('http(s)만 통과', async () => {
    const { safeImageHref } = await import('./safeImageHref')
    expect(safeImageHref('https://a.b/c.png')).toBe('https://a.b/c.png')
    expect(safeImageHref(' http://a.b/ ')).toBe('http://a.b/')
    for (const bad of ['javascript:alert(1)', 'data:,x', 'ftp://a.b', '', null, undefined, 3]) expect(safeImageHref(bad)).toBeNull()
  })
})

describe('인라인 모드(퀴즈 보기, DESIGN 8장)', () => {
  it('인라인 코드·강조는 그리고, 제목·목록·코드 블록은 벗겨 글자만 span 안에 남긴다', () => {
    const { container } = render(<Markdown inline>{'# 제목\n\n- 항목 `code` **굵게**\n\n```js\nx\n```'}</Markdown>)
    const root = container.firstElementChild as HTMLElement
    expect(root.tagName).toBe('SPAN')
    expect(root.querySelector('h1, ul, li, pre, p, div')).toBeNull()
    expect(root.querySelector('code')).toHaveTextContent('code')
    expect(root.querySelector('strong')).toHaveTextContent('굵게')
    expect(root).toHaveTextContent('제목')
  })

  it('HTML은 그대로 지운다(sanitize 유지)', () => {
    const { container } = render(<Markdown inline>{'<img src=x onerror="window.__xss=1"> 보기'}</Markdown>)
    expect(container.querySelector('img')).toBeNull()
    expect((window as unknown as { __xss?: unknown }).__xss).toBeUndefined()
  })
})
