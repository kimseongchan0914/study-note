import { Link } from 'react-router-dom'
import { Page } from '../layout/Page'

export const NOTE_NOT_FOUND_MESSAGE = '노트를 찾을 수 없어요. 삭제됐을 수 있어요.'

/** 404 NOT_FOUND(DESIGN 4장): 문구 + "목록으로". 상세·수정 화면이 같이 쓴다. */
export function NoteNotFound() {
  return (
    <Page className="flex flex-col items-center gap-3 pt-16 text-center">
      <p role="alert">{NOTE_NOT_FOUND_MESSAGE}</p>
      <Link to="/" className="inline-flex h-touch items-center px-2 text-small text-primary underline">
        목록으로
      </Link>
    </Page>
  )
}
