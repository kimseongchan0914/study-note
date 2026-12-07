import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { createQueryClient } from './api/queries'
import { routes } from './router'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

describe('라우트(DESIGN 2장)', () => {
  it.each([
    ['/login', '로그인'],
    ['/', '노트 목록'],
    ['/notes/new', '노트 작성'],
    ['/notes/3', '노트 상세 (id 3)'],
    ['/notes/3/edit', '노트 수정'],
    ['/notes/3/quiz', '퀴즈 풀이'],
    ['/notes/3/quiz/result/77', '퀴즈 결과 (시도 77)'],
  ])('%s → %s', (path, heading) => {
    renderAt(path)
    expect(screen.getByRole('heading', { name: heading, level: 2 })).toBeInTheDocument()
  })

  it('없는 경로는 찾을 수 없음', () => {
    renderAt('/nope')
    expect(screen.getByRole('heading', { name: '페이지를 찾을 수 없어요' })).toBeInTheDocument()
  })

  it('목록 상단 바: 앱 이름, 메뉴, 새 노트(휴대폰 FAB와 PC 버튼 모두 링크)', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'study-note', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '메뉴' })).toBeInTheDocument()
    const links = screen.getAllByRole('link', { name: '새 노트' })
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/notes/new', '/notes/new'])
  })
})
