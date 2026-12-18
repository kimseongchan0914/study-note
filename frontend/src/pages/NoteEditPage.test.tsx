import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../api/queries'
import type { NoteInput } from '../api/types'
import { DELETE_DESCRIPTION, DELETED_TOAST } from '../components/notes/DeleteNoteDialog'
import * as db from '../mocks/db'
import { errorResponse, resetMockState } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { currentPath, renderApp } from '../test/renderApp'
import { LEAVE_TITLE, SAVE_FAILED_TOAST, SESSION_EXPIRED_NOTICE, TAGS_FULL_HINT } from '../lib/noteForm'
import { api } from '../api/client'
import { queryKeys } from '../api/queries'
import { EMPTY_PREVIEW, SAVED_REGENERATING_TOAST, SAVED_TOAST } from './NoteEditPage'

const server = setupMockServer()

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

function noRetryClient() {
  const qc = createQueryClient()
  qc.setDefaultOptions({ queries: { retry: false } })
  return qc
}

async function openNew() {
  const user = userEvent.setup()
  const utils = renderApp('/notes/new')
  await screen.findByRole('heading', { level: 1, name: '새 노트' })
  return { user, ...utils }
}

const titleInput = () => screen.getByRole('textbox', { name: '제목' })
const bodyInput = () => screen.getByRole('textbox', { name: '본문' })
const tagInput = () => screen.getByRole('combobox', { name: '태그' })
const saveButton = () => screen.getByRole('button', { name: '저장' })
const chips = () => within(screen.queryByRole('list', { name: '넣은 태그' }) ?? document.createElement('ul')).queryAllByRole('listitem').map((li) => li.textContent?.replace('×', ''))

/** 큰 본문은 userEvent로 치면 느리므로 change 이벤트로 넣는다. */
function setBody(value: string) {
  fireEvent.change(bodyInput(), { target: { value } })
}

/** POST·PUT 요청 본문을 잡는다(응답은 원래 목 핸들러가 준다). */
function captureSaves() {
  const bodies: NoteInput[] = []
  server.events.on('request:start', async ({ request }) => {
    if (request.method === 'POST' || request.method === 'PUT') {
      if (/\/api\/notes(\/\d+)?$/.test(new URL(request.url).pathname)) bodies.push(await request.clone().json())
    }
  })
  return bodies
}

describe('새 노트 작성', () => {
  it('빈 화면: 제목·태그·본문, 쓰기 탭 선택, 글자 수 0, 삭제 버튼 없음', async () => {
    await openNew()
    expect(titleInput()).toHaveValue('')
    expect(tagInput()).toHaveValue('')
    expect(bodyInput()).toHaveValue('')
    expect(screen.getByRole('tab', { name: '쓰기' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('0 / 20,000')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '노트 삭제' })).toBeNull()
  })

  it('빈 제목·빈 본문은 저장하지 않고 필드 아래 문구, 고치면 문구가 사라진다', async () => {
    const saves = captureSaves()
    const { user } = await openNew()
    await user.click(saveButton())
    expect(await screen.findByText('제목을 입력해 주세요')).toBeInTheDocument()
    expect(screen.getByText('본문을 입력해 주세요')).toBeInTheDocument()
    expect(titleInput()).toHaveAttribute('aria-invalid', 'true')
    expect(titleInput()).toHaveFocus()
    expect(saves).toHaveLength(0)

    await user.type(titleInput(), '제목')
    expect(screen.queryByText('제목을 입력해 주세요')).toBeNull()
    setBody('   ')
    await user.click(saveButton())
    expect(await screen.findByText('본문을 입력해 주세요')).toBeInTheDocument()
    expect(saves).toHaveLength(0)
  })

  it('저장하면 POST 후 상세로 이동, "저장했어요" 토스트, 입력 중인 태그도 함께 저장', async () => {
    const saves = captureSaves()
    const { user, router } = await openNew()
    await user.type(titleInput(), '  새 글  ')
    await user.type(tagInput(), 'spring{Enter}Kotlin,')
    await user.type(tagInput(), 'draft')
    expect(chips()).toEqual(['Spring', 'Kotlin'])
    await user.type(bodyInput(), '# 본문')
    await user.click(saveButton())

    expect(await screen.findByText(SAVED_TOAST)).toBeInTheDocument()
    expect(saves[0]).toEqual({ title: '새 글', body: '# 본문', tags: ['Spring', 'Kotlin', 'draft'] })
    await waitFor(() => expect(currentPath(router)).toMatch(/^\/notes\/5$/))
    expect(await screen.findByRole('heading', { level: 1, name: '새 글' })).toBeInTheDocument()
    expect(db.findNote(5)?.tags).toEqual(['draft', 'Kotlin', 'Spring'])
  })

  it('저장 중에는 저장 버튼 스피너·비활성', async () => {
    server.use(
      http.post('/api/notes', async () => {
        await new Promise((r) => setTimeout(r, 300))
        return errorResponse(500, 'INTERNAL', 'x')
      }),
    )
    const { user } = await openNew()
    await user.type(titleInput(), 't')
    await user.type(bodyInput(), 'b')
    await user.click(saveButton())
    expect(saveButton()).toBeDisabled()
    expect(saveButton()).toHaveAttribute('aria-busy', 'true')
    expect(await screen.findByText(SAVE_FAILED_TOAST)).toBeInTheDocument()
  })
})

describe('태그 입력', () => {
  const TAGS = [
    { name: 'Java', noteCount: 1 },
    { name: 'JPA', noteCount: 5 },
    { name: 'javascript', noteCount: 3 },
    { name: 'Jackson', noteCount: 3 },
    { name: 'Jetty', noteCount: 2 },
    { name: 'JUnit', noteCount: 4 },
    { name: 'Spring', noteCount: 9 },
  ]

  it('한 글자부터 자동 완성 최대 5개(노트 수 많은 순, 대소문자 무시), 화살표+Enter·클릭으로 추가, 넣은 태그는 빠진다', async () => {
    server.use(http.get('/api/tags', () => HttpResponse.json({ items: TAGS })))
    const { user } = await openNew()
    await user.type(tagInput(), 'j')
    const list = await screen.findByRole('listbox', { name: '태그 자동 완성' })
    expect(tagInput()).toHaveAttribute('aria-expanded', 'true')
    expect(within(list).getAllByRole('option').map((o) => o.firstChild?.textContent)).toEqual([
      'JPA',
      'JUnit',
      'Jackson',
      'javascript',
      'Jetty',
    ])
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(within(list).getByRole('option', { name: /JUnit/ })).toHaveAttribute('aria-selected', 'true')
    expect(tagInput()).toHaveAttribute('aria-activedescendant', within(list).getByRole('option', { name: /JUnit/ }).id)
    await user.keyboard('{Enter}')
    expect(chips()).toEqual(['JUnit'])
    expect(tagInput()).toHaveValue('')

    await user.type(tagInput(), 'J')
    expect(within(screen.getByRole('listbox')).queryByRole('option', { name: /JUnit/ })).toBeNull()
    const java = within(screen.getByRole('listbox')).getAllByRole('option').find((o) => o.firstChild?.textContent === 'Java')!
    await user.click(java)
    expect(chips()).toEqual(['JUnit', 'Java'])

    await user.type(tagInput(), 'j')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible()
  })

  it('입력한 이름이 기존 태그와 대소문자만 다르면 기존 표시 이름, 같은 태그는 한 번만', async () => {
    server.use(http.get('/api/tags', () => HttpResponse.json({ items: TAGS })))
    const { user } = await openNew()
    await waitFor(() => expect(tagInput()).toBeEnabled())
    await user.type(tagInput(), 'jpa{Escape}{Enter}JPA{Escape}{Enter}new,NEW,')
    expect(chips()).toEqual(['JPA', 'new'])
  })

  it('× 와 빈 입력 Backspace로 삭제', async () => {
    const { user } = await openNew()
    await user.type(tagInput(), 'a,b,c,')
    await user.click(screen.getByRole('button', { name: 'b 태그 삭제' }))
    expect(chips()).toEqual(['a', 'c'])
    await user.type(tagInput(), '{Backspace}')
    expect(chips()).toEqual(['a'])
  })

  it('태그 상자 빈 곳을 눌러도 입력 칸에 포커스(누르는 영역 = 48px 상자)', async () => {
    const { user } = await openNew()
    const box = tagInput().parentElement!
    expect(box.className).toContain('min-h-tap')
    await user.click(box)
    expect(tagInput()).toHaveFocus()
  })

  it('한 태그 30자까지(입력 칸 maxLength), 10개가 차면 입력 칸이 막히고 안내', async () => {
    const { user } = await openNew()
    expect(tagInput()).toHaveAttribute('maxLength', '30')
    const thirty = 'a'.repeat(30)
    fireEvent.change(tagInput(), { target: { value: `${thirty},` } })
    expect(chips()).toEqual([thirty])
    await user.type(tagInput(), 't1,t2,t3,t4,t5,t6,t7,t8,t9,')
    expect(chips()).toHaveLength(10)
    expect(tagInput()).toBeDisabled()
    expect(tagInput()).toHaveAttribute('placeholder', TAGS_FULL_HINT)
    expect(screen.getAllByText(TAGS_FULL_HINT).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 't9 태그 삭제' }))
    expect(tagInput()).toBeEnabled()
  })

  it('한글 조합 중 Enter는 칩을 만들지 않는다', async () => {
    await openNew()
    fireEvent.change(tagInput(), { target: { value: '스프링' } })
    fireEvent.keyDown(tagInput(), { key: 'Enter', keyCode: 229 })
    expect(chips()).toEqual([])
    fireEvent.keyDown(tagInput(), { key: 'Enter' })
    expect(chips()).toEqual(['스프링'])
  })
})

describe('글자 수(UTF-16, 20,000자)', () => {
  it.each([
    [17_999, 'text-text-muted', true],
    [18_000, 'text-warning', true],
    [19_999, 'text-warning', true],
    [20_000, 'text-warning', true],
    [20_001, 'text-danger', false],
  ])('%d자: %s, 저장 가능 %s', async (len, tone, enabled) => {
    await openNew()
    setBody('a'.repeat(len))
    const counter = screen.getByText(`${new Intl.NumberFormat('ko-KR').format(len)} / 20,000`).parentElement!
    expect(counter).toHaveClass(tone)
    if (enabled) {
      expect(saveButton()).toBeEnabled()
      expect(screen.queryByText('20,000자까지 쓸 수 있어요')).toBeNull()
    } else {
      expect(saveButton()).toBeDisabled()
      expect(screen.getByText('20,000자까지 쓸 수 있어요')).toBeInTheDocument()
      expect(bodyInput()).toHaveAttribute('aria-invalid', 'true')
    }
  })
})

describe('쓰기 | 미리보기 탭', () => {
  it('tablist: 미리보기는 상세와 같은 마크다운 렌더러, 화살표로 탭 이동, 입력은 유지', async () => {
    const { user } = await openNew()
    const tablist = screen.getByRole('tablist', { name: '본문 보기' })
    const [write, preview] = within(tablist).getAllByRole('tab')
    expect(write).toHaveAttribute('aria-controls', screen.getByRole('tabpanel').id)
    for (const tab of [write, preview]) expect(tab.className).toContain('h-touch') // 터치 최소 44px

    await user.click(preview)
    expect(await screen.findByText(EMPTY_PREVIEW)).toBeInTheDocument()

    await user.click(write)
    await user.type(bodyInput(), '# 미리 제목')
    setBody('# 미리 제목\n\n![그림](https://example.com/a.png)')
    write.focus()
    await user.keyboard('{ArrowRight}')
    expect(preview).toHaveFocus()
    expect(preview).toHaveAttribute('aria-selected', 'true')
    const panel = screen.getByRole('tabpanel')
    expect(await within(panel).findByRole('heading', { level: 1, name: '미리 제목' })).toBeInTheDocument()
    expect(panel.querySelector('.md-img')).toHaveTextContent('🖼 이미지: 그림 · 원본 열기')
    expect(screen.queryByRole('textbox', { name: '본문' })).toBeNull() // 쓰기 패널은 숨김

    await user.keyboard('{ArrowLeft}')
    expect(write).toHaveFocus()
    expect(bodyInput()).toHaveValue('# 미리 제목\n\n![그림](https://example.com/a.png)')
  })
})

describe('서버 오류', () => {
  async function fillAndSave(user: ReturnType<typeof userEvent.setup>) {
    await user.type(titleInput(), '제목')
    await user.type(bodyInput(), '본문')
    await user.click(saveButton())
  }

  it('400 VALIDATION fields는 해당 필드 아래에', async () => {
    server.use(
      http.post('/api/notes', () =>
        errorResponse(400, 'VALIDATION', '입력 값을 확인하세요.', {
          fields: { title: '200자 이하', tags: '10개 이하' },
        }),
      ),
    )
    const { user } = await openNew()
    await fillAndSave(user)
    expect(await screen.findByText('200자 이하')).toBeInTheDocument()
    expect(screen.getByText('태그: 10개 이하')).toBeInTheDocument()
    expect(titleInput()).toHaveAccessibleDescription('200자 이하')
    expect(screen.queryByText(SAVE_FAILED_TOAST)).toBeNull()
  })

  it('400 NOTE_TOO_LONG은 meta(length, max)로 본문 아래', async () => {
    server.use(
      http.post('/api/notes', () =>
        errorResponse(400, 'NOTE_TOO_LONG', '본문이 너무 깁니다.', { meta: { length: 20_512, max: 20_000 } }),
      ),
    )
    const { user } = await openNew()
    await fillAndSave(user)
    expect(await screen.findByText('20,000자까지 쓸 수 있어요. (지금 20,512자)')).toBeInTheDocument()
  })

  it.each([
    ['500', () => errorResponse(500, 'INTERNAL', 'x')],
    ['fields 없는 VALIDATION(413 등)', () => errorResponse(413, 'VALIDATION', 'x')],
    ['네트워크', () => HttpResponse.error()],
  ])('그 밖 실패(%s)는 토스트, 입력은 그대로, 화면 이동 없음', async (_name, resolver) => {
    server.use(http.post('/api/notes', resolver))
    const { user, router } = await openNew()
    await fillAndSave(user)
    expect(await screen.findByText(SAVE_FAILED_TOAST)).toBeInTheDocument()
    expect(titleInput()).toHaveValue('제목')
    expect(bodyInput()).toHaveValue('본문')
    expect(currentPath(router)).toBe('/notes/new')
  })
})

describe('나가기 경고', () => {
  it('바뀐 내용이 없으면 바로 나간다', async () => {
    const { user, router } = await openNew()
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await waitFor(() => expect(currentPath(router)).toBe('/'))
  })

  it('바뀐 내용이 있으면 모달: 계속 쓰기는 머무름, 나가기는 이동', async () => {
    const { user, router } = await openNew()
    await user.type(titleInput(), '쓰는 중')
    await user.click(screen.getByRole('button', { name: '뒤로' }))
    const dialog = await screen.findByRole('dialog', { name: LEAVE_TITLE })
    await user.click(within(dialog).getByRole('button', { name: '계속 쓰기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(currentPath(router)).toBe('/notes/new')
    expect(titleInput()).toHaveValue('쓰는 중')

    await act(() => router.navigate('/'))
    await user.click(within(await screen.findByRole('dialog', { name: LEAVE_TITLE })).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(currentPath(router)).not.toBe('/notes/new'))
  })

  it('beforeunload: 바뀐 내용이 있을 때만 막는다', async () => {
    const { user } = await openNew()
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)
    await user.type(bodyInput(), 'x')
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)
  })

  it('저장 성공 후 이동은 막지 않는다', async () => {
    const { user, router } = await openNew()
    await user.type(titleInput(), 't')
    await user.type(bodyInput(), 'b')
    await user.click(saveButton())
    await waitFor(() => expect(currentPath(router)).toBe('/notes/5'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('노트 수정', () => {
  it('GET으로 채우고, 본문을 바꿔 저장하면 PUT → 상세 + 요약 다시 만들기 안내', async () => {
    const saves = captureSaves()
    const user = userEvent.setup()
    const { router } = renderApp('/notes/3/edit')
    expect(await screen.findByDisplayValue('N+1 문제와 fetch join')).toBeInTheDocument()
    expect(chips()).toEqual(['JPA', 'PostgreSQL'])
    await user.type(bodyInput(), '\n추가')
    await user.click(saveButton())
    expect(await screen.findByText(SAVED_REGENERATING_TOAST)).toBeInTheDocument()
    expect(currentPath(router)).toBe('/notes/3')
    expect(saves[0].body.endsWith('\n추가')).toBe(true)
  })

  it('제목만 바꾸면 "저장했어요"(요약 그대로)', async () => {
    const user = userEvent.setup()
    renderApp('/notes/3/edit')
    await user.type(await screen.findByDisplayValue('N+1 문제와 fetch join'), '!')
    await user.click(saveButton())
    expect(await screen.findByText(SAVED_TOAST)).toBeInTheDocument()
  })

  it('없는 노트는 "노트를 찾을 수 없어요" + 목록으로', async () => {
    renderApp('/notes/999/edit', { queryClient: noRetryClient() })
    expect(await screen.findByText('노트를 찾을 수 없어요. 삭제됐을 수 있어요.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '목록으로' })).toHaveAttribute('href', '/')
    expect(saveButton()).toBeDisabled()
  })

  it('하단 "노트 삭제" → 채운 danger 확인 → 목록 + "노트를 지웠어요", 고치던 중이어도 이탈 경고 없음', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/notes/3/edit')
    await user.type(await screen.findByDisplayValue('N+1 문제와 fetch join'), '수정 중')
    await user.click(screen.getByRole('button', { name: '노트 삭제' }))
    const dialog = await screen.findByRole('dialog', { name: '노트를 지울까요?' })
    expect(dialog).toHaveAccessibleDescription(DELETE_DESCRIPTION)
    const confirm = within(dialog).getByRole('button', { name: '삭제' })
    expect(confirm).toHaveClass('bg-danger', 'text-white')
    await user.click(confirm)
    expect(await screen.findByText(DELETED_TOAST)).toBeInTheDocument()
    expect(currentPath(router)).toBe('/')
    expect(screen.queryByRole('dialog', { name: LEAVE_TITLE })).toBeNull()
    expect(db.findNote(3)).toBeUndefined()
  })

  it('삭제 실패는 모달 안에 문구, 화면은 그대로', async () => {
    server.use(http.delete('/api/notes/:id', () => errorResponse(500, 'INTERNAL', 'x')))
    const user = userEvent.setup()
    renderApp('/notes/3/edit')
    await screen.findByDisplayValue('N+1 문제와 fetch join')
    await user.click(screen.getByRole('button', { name: '노트 삭제' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '삭제' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('문제가 생겼어요. 다시 시도해 주세요.')
  })
})

describe('세션 만료(401) 중 입력 보호(Chloe 확정 A안)', () => {
  /** 이 뒤로 모든 API가 401(세션 만료). client.ts는 window.location으로 next를 만든다. */
  function expireSession(path: string) {
    window.history.replaceState(null, '', path)
    server.use(http.all('/api/*', () => errorResponse(401, 'UNAUTHENTICATED', '로그인이 필요합니다.')))
  }

  function expectSingleBanner() {
    const alerts = screen.getAllByRole('alert').filter((a) => a.textContent?.includes(SESSION_EXPIRED_NOTICE))
    expect(alerts).toHaveLength(1)
    const banner = alerts[0]
    expect(within(banner).queryByRole('button', { name: '닫기' })).toBeNull()
    expect(within(banner).getByRole('button', { name: '다시 로그인' })).toBeInTheDocument()
    return banner
  }

  it('새 노트: 저장 중 401 → 이동 없이 배너, 다시 401이 와도 모달 없음, 저장은 나가기 경고 → 계속 쓰기면 입력 유지', async () => {
    const { user, router, queryClient } = await openNew()
    await user.type(titleInput(), '쓰던 제목')
    await user.type(bodyInput(), '쓰던 본문')
    await waitFor(() => expect(queryClient.getQueryData(queryKeys.tags)).toBeDefined())
    expireSession('/notes/new')

    await user.click(saveButton())
    expect(await screen.findByText(SESSION_EXPIRED_NOTICE)).toBeInTheDocument()
    expectSingleBanner()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(currentPath(router)).toBe('/notes/new')
    expect(queryClient.getQueryData(queryKeys.tags)).toBeDefined() // 캐시를 비우지 않았다
    expect(screen.queryByText(SAVE_FAILED_TOAST)).toBeNull()

    // 뒤에서 또 401(태그 다시 읽기 등): 모달·이동·배너 추가 없음
    await api.get('/tags').catch(() => undefined)
    await api.get('/ai/usage').catch(() => undefined)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(currentPath(router)).toBe('/notes/new')
    expectSingleBanner()

    // 만료 뒤 저장 → 나가기 경고 → 계속 쓰기
    await user.click(saveButton())
    const dialog = await screen.findByRole('dialog', { name: LEAVE_TITLE })
    await user.click(within(dialog).getByRole('button', { name: '계속 쓰기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(titleInput()).toHaveValue('쓰던 제목')
    expect(bodyInput()).toHaveValue('쓰던 본문')
    await user.type(bodyInput(), '!') // 계속 쓸 수 있다
    await api.get('/tags').catch(() => undefined)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('dialog')).toBeNull()

    // 배너의 "다시 로그인" → 나가기 경고 → 나가기 → /login?next=지금 화면
    await user.click(within(expectSingleBanner()).getByRole('button', { name: '다시 로그인' }))
    await user.click(within(await screen.findByRole('dialog', { name: LEAVE_TITLE })).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2Fnew'))
    expect(await screen.findByText('다시 로그인해 주세요')).toBeInTheDocument()
    expect(queryClient.getQueryData(queryKeys.tags)).toBeUndefined() // 나갈 때 비운다
  })

  it('수정: 401 뒤에도 폼이 내려가지 않음(노트 쿼리가 비어도), 뒤로 → 계속 쓰기 유지, 나가기는 로그인으로', async () => {
    const user = userEvent.setup()
    const { router, queryClient } = renderApp('/notes/3/edit')
    await user.type(await screen.findByDisplayValue('N+1 문제와 fetch join'), ' 수정')
    expireSession('/notes/3/edit')

    await api.get('/notes/3').catch(() => undefined)
    expect(await screen.findByText(SESSION_EXPIRED_NOTICE)).toBeInTheDocument()
    expectSingleBanner()
    expect(screen.queryByRole('dialog')).toBeNull()

    // 노트 쿼리가 비어도(예전 clear 동작) 폼과 입력은 그대로
    queryClient.removeQueries({ queryKey: queryKeys.note(3) })
    await new Promise((r) => setTimeout(r, 50))
    expect(titleInput()).toHaveValue('N+1 문제와 fetch join 수정')
    expect(screen.queryByRole('status', { name: '노트 불러오는 중' })).toBeNull()

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(await screen.findByRole('dialog', { name: LEAVE_TITLE })).getByRole('button', { name: '계속 쓰기' }))
    expect(currentPath(router)).toBe('/notes/3/edit')
    expect(titleInput()).toHaveValue('N+1 문제와 fetch join 수정')
    await api.get('/notes/3').catch(() => undefined)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(screen.getByRole('button', { name: '뒤로' }))
    await user.click(within(await screen.findByRole('dialog', { name: LEAVE_TITLE })).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F3%2Fedit'))
  })

  it('바뀐 내용이 없으면 401에 바로 로그인으로(회귀)', async () => {
    const { router } = renderApp('/notes/3/edit')
    await screen.findByDisplayValue('N+1 문제와 fetch join')
    expireSession('/notes/3/edit')
    await api.get('/notes/3').catch(() => undefined)
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F3%2Fedit'))
    expect(screen.queryByText(SESSION_EXPIRED_NOTICE)).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('새 노트에 아무것도 안 썼으면 401에 바로 로그인으로(회귀)', async () => {
    const { router } = await openNew()
    expireSession('/notes/new')
    await api.get('/tags').catch(() => undefined)
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2Fnew'))
  })
})

describe('로그인 확인(me) 재조회 401 — 재연결(refetchOnReconnect)', () => {
  function expireSession(path: string) {
    window.history.replaceState(null, '', path)
    server.use(http.all('/api/*', () => errorResponse(401, 'UNAUTHENTICATED', '로그인이 필요합니다.')))
  }

  /** me의 staleTime(10초)이 지난 뒤 오프라인 → 온라인(TanStack 기본 refetchOnReconnect) */
  async function reconnectAfterStale() {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 11_000)
    await act(async () => {
      onlineManager.setOnline(false)
      onlineManager.setOnline(true)
    })
  }

  afterEach(() => {
    onlineManager.setOnline(true)
    vi.useRealTimers()
  })

  it('입력 중 재연결 → me 401 → 배너, 입력 유지, 이동 없음(새 노트)', async () => {
    const { user, router } = await openNew()
    await user.type(titleInput(), '쓰던 제목')
    expireSession('/notes/new')
    await reconnectAfterStale()

    expect(await screen.findByText(SESSION_EXPIRED_NOTICE)).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 50))
    expect(currentPath(router)).toBe('/notes/new')
    expect(titleInput()).toHaveValue('쓰던 제목')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getAllByRole('alert').filter((a) => a.textContent?.includes(SESSION_EXPIRED_NOTICE))).toHaveLength(1)
  })

  it('입력 중 재연결 → me 401(수정 화면)도 폼 유지', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/notes/3/edit')
    await user.type(await screen.findByDisplayValue('N+1 문제와 fetch join'), '!')
    expireSession('/notes/3/edit')
    await reconnectAfterStale()

    expect(await screen.findByText(SESSION_EXPIRED_NOTICE)).toBeInTheDocument()
    expect(currentPath(router)).toBe('/notes/3/edit')
    expect(titleInput()).toHaveValue('N+1 문제와 fetch join!')
  })

  it('입력 없음 → 재연결 me 401 → 바로 로그인(세션 만료 안내)', async () => {
    const { router } = await openNew()
    expireSession('/notes/new')
    await reconnectAfterStale()
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2Fnew'))
    expect(await screen.findByText('다시 로그인해 주세요')).toBeInTheDocument()
  })

  it('이미 로그인 확인된 뒤 me 재조회가 네트워크 오류면 화면을 내리지 않는다', async () => {
    const { user, router, queryClient } = await openNew()
    await user.type(titleInput(), '쓰던 제목')
    server.use(http.get('/api/auth/me', () => HttpResponse.error()))
    await reconnectAfterStale()
    // 네트워크 오류는 2번 다시 시도(약 3초) 뒤에 오류 상태가 된다.
    await waitFor(() => expect(queryClient.getQueryState(queryKeys.me)?.status).toBe('error'), { timeout: 8000 })
    await new Promise((r) => setTimeout(r, 50))
    expect(currentPath(router)).toBe('/notes/new')
    expect(titleInput()).toHaveValue('쓰던 제목')
    expect(screen.queryByText('다시 시도')).toBeNull()
  }, 15_000)

  it('처음 로딩 me 401 → 로그인(회귀, 세션 만료 안내 없음)', async () => {
    resetMockState({ loggedIn: false })
    const { router } = renderApp('/notes/new')
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2Fnew'))
    expect(screen.queryByText('다시 로그인해 주세요')).toBeNull()
    expect(screen.queryByRole('textbox', { name: '제목' })).toBeNull()
  })
})
