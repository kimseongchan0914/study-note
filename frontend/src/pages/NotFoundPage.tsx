import { Link } from 'react-router-dom'
import { Page } from '../components/layout/Page'
import { TopBar } from '../components/layout/TopBar'

export function NotFoundPage() {
  return (
    <>
      <TopBar title={<span>study-note</span>} />
      <Page className="text-center">
        <h1 className="mt-16 text-heading">페이지를 찾을 수 없어요</h1>
        <Link to="/" className="mt-4 inline-block text-small text-primary underline">
          목록으로
        </Link>
      </Page>
    </>
  )
}
