import { useNavigate, useParams } from 'react-router-dom'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Button } from '../components/ui'
import { Placeholder } from './Placeholder'

export function NoteEditPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const isNew = id === undefined
  return (
    <>
      <TopBar
        left={
          <IconButton label="뒤로" onClick={() => navigate(isNew ? '/' : `/notes/${id}`)}>
            ←
          </IconButton>
        }
        title={<h1>{isNew ? '새 노트' : '노트 수정'}</h1>}
        centerTitle
        right={
          <Button variant="ghost" disabled>
            저장
          </Button>
        }
      />
      <Page>
        <Placeholder title={isNew ? '노트 작성' : '노트 수정'} issue="#12 P3b" />
      </Page>
    </>
  )
}
