import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '../api/queries'
import type { NoteDetail } from '../api/types'
import * as db from '../mocks/db'
import { resetMockState } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { renderApp } from '../test/renderApp'

/**
 * 상세 폴링 연결(refetchInterval = notePollInterval). 3초 값과 조건표는 lib/summary.test.ts가 본다.
 * 여기서는 테스트가 빨리 끝나게 간격만 30ms로 줄이고, "언제 돌고 언제 멈추는지"를 실제 요청 수로 확인한다.
 */
const FAST_MS = 30
vi.mock('../lib/summary', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../lib/summary')>()
  return {
    ...mod,
    notePollInterval: (...args: Parameters<typeof mod.notePollInterval>) => (mod.notePollInterval(...args) ? FAST_MS : false),
  }
})

const server = setupMockServer()
const FAR_FUTURE = Number.MAX_SAFE_INTEGER // 목 생성이 저절로 끝나지 않게

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

function countNoteGets(id: number) {
  const counter = { n: 0 }
  const onReq = ({ request }: { request: Request }) => {
    if (request.method === 'GET' && new URL(request.url).pathname === `/api/notes/${id}`) counter.n++
  }
  server.events.on('request:start', onReq)
  return { counter, stop: () => server.events.removeListener('request:start', onReq) }
}

function pendingNote() {
  const note = db.createNote({ title: '폴링', body: '본문 문장입니다.', tags: [] })
  note.summary.startedAt = FAR_FUTURE
  return note
}

describe('상세 폴링(DESIGN 3.4)', () => {
  it('요약 PENDING 동안 다시 읽고, DONE이 되면 요약을 그리고 멈춘다', async () => {
    const note = pendingNote()
    const { counter, stop } = countNoteGets(note.id)
    renderApp(`/notes/${note.id}`)
    const card = await screen.findByRole('region', { name: 'AI 요약' })
    await waitFor(() => expect(counter.n).toBeGreaterThanOrEqual(3))

    note.summary = { ...note.summary, status: 'DONE', lines: ['완성된 요약'], failReason: null }
    expect(await within(card).findByText('완성된 요약')).toBeInTheDocument()
    const after = counter.n
    await sleep(FAST_MS * 6)
    expect(counter.n).toBe(after)
    stop()
  })

  it('PENDING → FAILED로 끝나도 멈춘다', async () => {
    const note = pendingNote()
    const { counter, stop } = countNoteGets(note.id)
    renderApp(`/notes/${note.id}`)
    const card = await screen.findByRole('region', { name: 'AI 요약' })
    await waitFor(() => expect(counter.n).toBeGreaterThanOrEqual(2))
    note.summary = { ...note.summary, status: 'FAILED', failReason: 'AI_TEMPORARY' }
    expect(await within(card).findByText('요약을 만들지 못했어요')).toBeInTheDocument()
    const after = counter.n
    await sleep(FAST_MS * 6)
    expect(counter.n).toBe(after)
    stop()
  })

  it('퀴즈 GENERATING 동안 다시 읽고, 끝나면 멈춘다', async () => {
    const note = pendingNote()
    note.summary = { ...note.summary, status: 'DONE', lines: ['요약'] }
    note.quizGen = { status: 'GENERATING', failReason: null, startedAt: FAR_FUTURE }
    const { counter, stop } = countNoteGets(note.id)
    const { queryClient } = renderApp(`/notes/${note.id}`)
    await screen.findByRole('region', { name: 'AI 요약' })
    await waitFor(() => expect(counter.n).toBeGreaterThanOrEqual(3))

    note.quizGen = { status: 'IDLE', failReason: null, startedAt: 0 }
    // 끝난 상태를 한 번 읽을 때까지 기다린 뒤 요청 수를 잰다
    await waitFor(() =>
      expect(queryClient.getQueryData<NoteDetail>(queryKeys.note(note.id))?.quizGeneration.status).toBe('IDLE'),
    )
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    const after = counter.n
    await sleep(FAST_MS * 6)
    expect(counter.n).toBe(after)
    stop()
  })

  it('요약·퀴즈 둘 다 진행 중이 아니면 처음부터 폴링하지 않는다', async () => {
    const note = pendingNote()
    note.summary = { ...note.summary, status: 'DONE', lines: ['요약'] }
    const { counter, stop } = countNoteGets(note.id)
    renderApp(`/notes/${note.id}`)
    await screen.findByRole('region', { name: 'AI 요약' })
    await sleep(FAST_MS * 6)
    expect(counter.n).toBe(1)
    stop()
  })

  it('폴링 중 상세 요청이 실패하면(다른 탭에서 삭제해 404) 이전 PENDING 값이 남아 있어도 멈춘다', async () => {
    const note = pendingNote()
    const { counter, stop } = countNoteGets(note.id)
    renderApp(`/notes/${note.id}`)
    await screen.findByRole('region', { name: 'AI 요약' })
    await waitFor(() => expect(counter.n).toBeGreaterThanOrEqual(2))

    db.deleteNote(note.id)
    expect(await screen.findByText(/노트를 찾을 수 없어요/)).toBeInTheDocument()
    const after = counter.n
    await sleep(FAST_MS * 6)
    expect(counter.n).toBe(after)
    stop()
  })
})
