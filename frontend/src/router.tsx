import { createBrowserRouter, type RouteObject } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { LoginPage } from './pages/LoginPage'
import { NoteDetailPage } from './pages/NoteDetailPage'
import { NoteEditPage } from './pages/NoteEditPage'
import { NoteListPage } from './pages/NoteListPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { QuizPage } from './pages/QuizPage'
import { ResultPage } from './pages/ResultPage'

/** DESIGN.md 2장 경로표. 화면은 6개(작성/수정은 한 화면). 인증 가드(RequireAuth)는 #10 P2. */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/', element: <NoteListPage /> },
      { path: '/notes/new', element: <NoteEditPage /> },
      { path: '/notes/:id', element: <NoteDetailPage /> },
      { path: '/notes/:id/edit', element: <NoteEditPage /> },
      { path: '/notes/:id/quiz', element: <QuizPage /> },
      { path: '/notes/:id/quiz/result/:attemptId', element: <ResultPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
