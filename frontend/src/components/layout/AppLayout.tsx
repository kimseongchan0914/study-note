import { Outlet, ScrollRestoration } from 'react-router-dom'

/** 모든 화면의 공통 틀. 화면별 상단 바는 각 페이지가 TopBar로 그린다(화면마다 왼쪽·오른쪽 버튼이 다름). */
export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <Outlet />
      <ScrollRestoration />
    </div>
  )
}
