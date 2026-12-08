import type { Element } from 'hast'
import Markdown_, { type Components, type Options } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import bash from 'highlight.js/lib/languages/bash'
import java from 'highlight.js/lib/languages/java'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import yaml from 'highlight.js/lib/languages/yaml'
import { cn } from '../../lib/cn'

/** DESIGN 8장: 구문 강조는 이 7개 언어만 등록한다(별칭 kt·sh·yml·ts 등은 각 문법이 등록). */
const HIGHLIGHT_LANGUAGES = { kotlin, java, sql, yaml, json, bash, typescript }

/**
 * 플러그인 순서는 바꾸지 않는다(DESIGN 8장, ARCHITECTURE와 같음).
 * remark-gfm → (mdast→hast, 원본 HTML은 버림) → rehype-sanitize(기본 스키마) → rehype-highlight.
 * rehype-raw는 쓰지 않는다: 본문의 HTML 태그는 렌더하지 않고 지운다.
 * sanitize 뒤에 highlight를 두어야 강조용 span·hljs 클래스가 지워지지 않고, 강조기에 들어가는 입력은 이미 정리된 트리다.
 */
const remarkPlugins = [remarkGfm]
const rehypePlugins: Options['rehypePlugins'] = [rehypeSanitize, [rehypeHighlight, { languages: HIGHLIGHT_LANGUAGES }]]

function codeLanguage(pre: Element | undefined): string | null {
  const code = pre?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code')
  const classes = code?.properties?.className
  if (!Array.isArray(classes)) return null
  for (const c of classes) {
    if (typeof c === 'string' && c.startsWith('language-')) return c.slice('language-'.length)
  }
  return null
}

const components: Components = {
  // 링크는 모두 새 창. 원래 페이지를 새 창이 조작하지 못하게 noopener, 리퍼러도 보내지 않는다.
  a: ({ node, ...props }) => {
    void node // DOM 속성으로 넘기지 않는다
    return <a {...props} target="_blank" rel="noopener noreferrer" />
  },
  // 코드 블록: 블록 안에서만 가로 스크롤, 오른쪽 위 언어 이름
  pre: ({ node, children, ...props }) => {
    const lang = codeLanguage(node)
    return (
      <div className="md-code">
        {lang && (
          <span className="md-code-lang" aria-hidden="true">
            {lang}
          </span>
        )}
        <pre {...props} tabIndex={0} className="overflow-x-auto">
          {children}
        </pre>
      </div>
    )
  },
  // 표: 감싸는 div에서만 가로 스크롤
  table: ({ node, ...props }) => {
    void node
    return (
      <div className="md-table overflow-x-auto" tabIndex={0}>
        <table {...props} />
      </div>
    )
  },
}

interface MarkdownProps {
  children: string
  className?: string
}

/** 노트 본문·요약 등 사용자가 쓴 마크다운을 안전하게 보여 준다(DESIGN 8장). */
export function Markdown({ children, className }: MarkdownProps) {
  return (
    <div className={cn('md', className)}>
      <Markdown_ remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
        {children}
      </Markdown_>
    </div>
  )
}
