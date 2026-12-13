import type { AiUsage, NoteDetail } from '../api/types'

/**
 * 상세 요약 카드·폴링 규칙(DESIGN 3.4, API.md §3·§5). 화면 없이 테스트할 수 있게 순수 함수로 둔다.
 */

/** 상세 폴링 간격(DESIGN 3.4: 3초마다 다시 확인) */
export const NOTE_POLL_MS = 3_000

/**
 * 상세 useQuery의 refetchInterval. 요약이 PENDING이거나 퀴즈가 GENERATING인 동안만 3초, 둘 다 끝나면 false(멈춤).
 * 아직 데이터가 없으면(첫 로딩·오류) 폴링하지 않는다.
 * 폴링 중 요청이 실패하면(예: 다른 탭에서 지워 404) data에 이전 PENDING 값이 남아 있어도 멈춘다(status === 'error').
 */
export function notePollInterval(
  note: NoteDetail | undefined,
  status: 'pending' | 'error' | 'success' = 'success',
): number | false {
  if (!note || status === 'error') return false
  return note.summary.status === 'PENDING' || note.quizGeneration.status === 'GENERATING' ? NOTE_POLL_MS : false
}

/** 본문 저장과 요약 PENDING 전환은 한 트랜잭션에서 거의 같은 시각에 일어난다. 이 차이 안이면 "수정 때문에 다시 만드는 중"으로 본다. */
const EDIT_REBUILD_WINDOW_MS = 2_000

/**
 * 요약이 본문보다 오래돼 다시 만드는 중인지(수정 후 요약 오래됨 안내, mockups "노트가 바뀌어 요약을 다시 만들고 있어요").
 * API의 DONE은 항상 현재 본문 기준이라 오래된 요약은 보이지 않고, 본문이 바뀌면 바로 PENDING이 된다(API.md §3).
 * 그래서 "PENDING + 노트가 생성 뒤 수정됨 + 요약 PENDING 전환 시각이 마지막 수정 시각과 같음"으로 판단한다.
 * "다시 생성"으로 PENDING이 된 경우는 요약 시각이 수정 시각보다 한참 뒤라 해당하지 않는다.
 */
export function isSummaryRebuildingAfterEdit(note: Pick<NoteDetail, 'createdAt' | 'updatedAt' | 'summary'>): boolean {
  if (note.summary.status !== 'PENDING') return false
  const created = Date.parse(note.createdAt)
  const updated = Date.parse(note.updatedAt)
  const summaryAt = Date.parse(note.summary.updatedAt)
  if ([created, updated, summaryAt].some(Number.isNaN)) return false
  if (updated <= created) return false
  return Math.abs(summaryAt - updated) <= EDIT_REBUILD_WINDOW_MS
}

/** 오늘 남은 다시 만들기 횟수(요약·퀴즈 합산, DESIGN 3.4). 0보다 작아지지 않는다. */
export function regenRemaining(usage: Pick<AiUsage, 'regenUsed' | 'regenLimit'>): number {
  return Math.max(0, usage.regenLimit - usage.regenUsed)
}
