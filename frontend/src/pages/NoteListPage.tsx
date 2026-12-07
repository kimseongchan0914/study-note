import { Link, useSearchParams } from 'react-router-dom'
import { AppMenu } from '../components/layout/AppMenu'
import { Page } from '../components/layout/Page'
import { TopBar } from '../components/layout/TopBar'
import { Placeholder } from './Placeholder'

export function NoteListPage() {
  const [params] = useSearchParams()
  const tag = params.get('tag')
  return (
    <>
      <TopBar
        title={<h1>study-note</h1>}
        right={
          <>
            <Link
              to="/notes/new"
              className="hidden h-touch items-center rounded-control bg-primary px-4 text-small font-semibold text-white hover:bg-primary-hover pc:inline-flex"
            >
              새 노트
            </Link>
            <AppMenu />
          </>
        }
      />
      <Page>
        <Placeholder title="노트 목록" issue="#11 P3a">
          {tag && <p className="mt-1">선택한 태그: {tag}</p>}
        </Placeholder>
      </Page>
      {/* 휴대폰: 오른쪽 아래 떠 있는 원형 버튼 56px. PC는 상단 바 "새 노트". */}
      <Link
        to="/notes/new"
        aria-label="새 노트"
        className="fixed bottom-[calc(24px+env(safe-area-inset-bottom))] right-4 z-20 grid h-14 w-14 place-items-center rounded-full bg-primary text-[28px] text-white shadow-float hover:bg-primary-hover pc:hidden"
      >
        <span aria-hidden="true">+</span>
      </Link>
    </>
  )
}
