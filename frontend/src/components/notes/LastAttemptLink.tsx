import { Link } from 'react-router-dom'
import type { LastAttempt } from '../../api/types'
import { formatRelativeDate } from '../../lib/time'

/**
 * 상세 퀴즈 카드의 "최근 4/5 · 어제"(DESIGN 3.4). 누르면 그 결과 화면(/notes/:id/quiz/result/:attemptId).
 * lastAttempt는 이 노트의 모든 퀴즈 중 가장 최근 시도(API.md §3). 퀴즈 카드(#16)가 그대로 가져다 쓴다.
 */
export function LastAttemptLink({ noteId, attempt, now }: { noteId: number; attempt: LastAttempt; now?: Date }) {
  return (
    <Link
      to={`/notes/${noteId}/quiz/result/${attempt.id}`}
      className="inline-flex min-h-touch items-center text-small text-primary underline"
    >
      최근 {attempt.score}/{attempt.total}
      {' · '}
      <time dateTime={attempt.at}>{formatRelativeDate(attempt.at, now)}</time>
    </Link>
  )
}
