import { useNavigate, useParams } from 'react-router-dom'
import { BottomBar } from '../components/layout/BottomBar'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Button } from '../components/ui'
import { Placeholder } from './Placeholder'

export function QuizPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <>
      <TopBar
        left={
          <IconButton label="닫기" onClick={() => navigate(`/notes/${id}`)}>
            ×
          </IconButton>
        }
        title={<h1>퀴즈</h1>}
        centerTitle
        right={<span className="block w-touch" aria-hidden="true" />}
      />
      <Page width="narrow" withBottomBar>
        <Placeholder title="퀴즈 풀이" issue="#16 P6" />
      </Page>
      <BottomBar>
        <Button variant="secondary" size="lg" disabled>
          이전
        </Button>
        <Button size="lg" disabled>
          다음
        </Button>
      </BottomBar>
    </>
  )
}
