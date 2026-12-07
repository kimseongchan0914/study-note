import { useNavigate, useParams } from 'react-router-dom'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Placeholder } from './Placeholder'

export function NoteDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <>
      <TopBar
        left={
          <IconButton label="목록으로" onClick={() => navigate('/')}>
            ←
          </IconButton>
        }
        right={
          <>
            <IconButton label="수정" onClick={() => navigate(`/notes/${id}/edit`)}>
              ✎
            </IconButton>
            <IconButton label="더보기">⋯</IconButton>
          </>
        }
      />
      {/* 휴대폰: 제목 → 요약·퀴즈 카드 → 본문. PC(1024px~): 본문 720px 왼쪽, 카드 320px 오른쪽(간격 32px). */}
      <Page width="detail" className="pc:grid pc:grid-cols-[minmax(0,720px)_320px] pc:justify-center pc:gap-8">
        <aside className="space-y-3 pc:col-start-2 pc:row-start-1">
          <Placeholder title="요약 카드" issue="#14 P5" />
          <Placeholder title="퀴즈 카드" issue="#16 P6" />
        </aside>
        <div className="mt-6 min-w-0 pc:col-start-1 pc:row-start-1 pc:mt-0">
          <Placeholder title={`노트 상세 (id ${id})`} issue="#11 P3a" />
        </div>
      </Page>
    </>
  )
}
