import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { NoteListItem } from '../../api/types'

const preload = vi.fn()
vi.mock('../markdown/loadMarkdown', () => ({ preloadMarkdown: () => preload(), loadMarkdown: vi.fn() }))

const { NoteCard } = await import('./NoteCard')

const note: NoteListItem = {
  id: 7,
  title: '제목',
  tags: [],
  preview: '미리보기',
  updatedAt: '2026-12-07T08:00:00Z',
  summaryStatus: 'DONE',
  lastScore: null,
}

describe('NoteCard 마크다운 청크 미리 받기', () => {
  it('마우스 올림·터치·키보드 포커스에서 preloadMarkdown을 부른다', () => {
    render(
      <MemoryRouter>
        <NoteCard note={note} />
      </MemoryRouter>,
    )
    const link = screen.getByRole('link')
    fireEvent.mouseEnter(link)
    fireEvent.touchStart(link)
    fireEvent.focus(link)
    expect(preload).toHaveBeenCalledTimes(3) // 중복 호출은 loadMarkdown이 한 번으로 합친다(loadMarkdown.test)
  })
})
