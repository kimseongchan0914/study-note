import type { AiUsage, QuizView } from '../api/types'
import { formatResetTime, isPast } from './time'

/**
 * 상세 퀴즈 카드 문구·판단(DESIGN 3.4 퀴즈 카드 표). 화면 없이 테스트할 수 있게 순수 함수로 둔다.
 * 카드는 "풀기 영역"(quiz만 봄)과 "만들기 상태 줄"(quizGeneration만 봄)로 나뉜다.
 */

/** 처음 만들기(quiz 없음) 생성 중 문구. n = expectedQuestionCount */
export function quizGeneratingText(n: number): string {
  return `${n}문항을 만들고 있어요 (최대 30초)`
}

/** 다시 만들기(quiz 있음) 생성 중 문구. n = expectedQuestionCount */
export function quizRegeneratingText(n: number): string {
  return `새 ${n}문항 퀴즈를 만들고 있어요. 지금 퀴즈는 계속 풀 수 있어요.`
}

/**
 * LIMITED이고 아직 막혀 있을 때 상태 줄 문구. 시각은 usage.resetAt(한국 시간).
 * quiz가 없으면 "퀴즈를", 있으면 "새 퀴즈를". 시각을 모르면(usage 못 읽음) 시각 부분만 뺀다.
 */
export function quizLimitText(hasQuiz: boolean, resetAt: string | null | undefined): string {
  const time = formatResetTime(resetAt)
  const head = '오늘 AI 사용량을 다 썼어요.'
  if (!time) return head
  return `${head} ${time}에 ${hasQuiz ? '새 퀴즈를' : '퀴즈를'} 만들 수 있어요.`
}

/** LIMITED에서 한도가 풀렸을 때 문구 */
export function quizUnblockedText(hasQuiz: boolean): string {
  return hasQuiz ? '이제 새 퀴즈를 만들 수 있어요' : '이제 퀴즈를 만들 수 있어요'
}

/**
 * 퀴즈 생성 한도가 풀렸는지(DESIGN 3.4 LIMITED 행): quizBlocked가 false거나 resetAt이 지났으면 true.
 * usage를 아직 못 읽었으면 막힌 것으로 본다(버튼 없음).
 */
export function isQuizUnblocked(usage: Pick<AiUsage, 'quizBlocked' | 'resetAt'> | undefined): boolean {
  return !!usage && (!usage.quizBlocked || isPast(usage.resetAt))
}

/** 퀴즈 화면 폴링 간격(API.md §6: GENERATING 동안 3초) */
export const QUIZ_POLL_MS = 3_000

/**
 * 퀴즈 화면 useQuery(['quiz', noteId])의 refetchInterval. quizGeneration GENERATING 동안만 3초.
 * 데이터가 없거나 요청이 실패하면(status error, 예: 노트 삭제 404) 멈춘다.
 */
export function quizPollInterval(
  view: QuizView | undefined,
  status: 'pending' | 'error' | 'success' = 'success',
): number | false {
  if (!view || status === 'error') return false
  return view.quizGeneration.status === 'GENERATING' ? QUIZ_POLL_MS : false
}

/** 퀴즈 화면 생성 중 문구(n = expectedQuestionCount) */
export function quizPlayGeneratingText(n: number): string {
  return `${n}문항을 만들고 있어요`
}

export const QUIZ_EMPTY_TEXT = '아직 풀 수 있는 퀴즈가 없어요'
export const QUIZ_NEW_READY_TEXT = '새 퀴즈가 준비됐어요. 이 퀴즈를 제출한 뒤 결과 화면에서 풀 수 있어요.'
export const QUIZ_LEAVE_TITLE = '푼 답이 저장되지 않아요. 나갈까요?'
export const QUIZ_SESSION_EXPIRED_NOTICE = '로그인이 만료됐어요. 고른 답을 기억해 두고 다시 로그인해 주세요.'
