import { useNavigate, useParams } from 'react-router-dom'
import { BottomBar } from '../components/layout/BottomBar'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Button } from '../components/ui'
import { Placeholder } from './Placeholder'

export function ResultPage() {
  const { id, attemptId } = useParams()
  const navigate = useNavigate()
  return (
    <>
      <TopBar
        left={
          <IconButton label="노트로" onClick={() => navigate(`/notes/${id}`)}>
            ←
          </IconButton>
        }
        title={<h1>결과</h1>}
        centerTitle
        right={<span className="block w-touch" aria-hidden="true" />}
      />
      <Page width="narrow" withBottomBar>
        <Placeholder title={`퀴즈 결과 (시도 ${attemptId})`} issue="#18 P7" />
      </Page>
      <BottomBar>
        <Button variant="secondary" size="lg" onClick={() => navigate(`/notes/${id}`)}>
          노트로
        </Button>
        <Button size="lg" onClick={() => navigate(`/notes/${id}/quiz`)}>
          다시 풀기
        </Button>
      </BottomBar>
    </>
  )
}
