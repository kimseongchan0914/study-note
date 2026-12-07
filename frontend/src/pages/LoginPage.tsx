import { Page } from '../components/layout/Page'
import { Placeholder } from './Placeholder'

export function LoginPage() {
  return (
    <Page className="flex flex-1 flex-col justify-center">
      <div className="mb-8 text-center">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-[14px] bg-primary text-[26px] text-white"
        >
          ✎
        </div>
        <h1 className="text-title">study-note</h1>
        <p className="text-small text-text-muted">쓰고, 바로 확인하는 공부 노트</p>
      </div>
      <Placeholder title="로그인" issue="#10 P2" />
    </Page>
  )
}
