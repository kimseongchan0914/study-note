import type { TagItem } from '../api/types'
import { NOTE_BODY_MAX } from './errors'

/**
 * 작성/수정 화면 규칙(DESIGN 3.3, API.md §3). 검증은 서버(NoteInput)와 같은 기준이다.
 * 길이는 모두 UTF-16 길이(JS `length`).
 */
export const TITLE_MAX = 200
export const TAGS_MAX = 10
export const TAG_MAX_LENGTH = 30
/** 이 글자 수부터 글자 수를 경고 색으로 */
export const BODY_WARN_FROM = 18_000
export const SUGGESTION_LIMIT = 5

export const TITLE_REQUIRED = '제목을 입력해 주세요'
export const BODY_REQUIRED = '본문을 입력해 주세요'
export const SAVE_FAILED_TOAST = '저장하지 못했어요. 다시 시도해 주세요'
export const LEAVE_TITLE = '저장하지 않은 내용이 있어요. 나갈까요?'
/** 작성 중 세션 만료(401) 안내(Chloe 확정, PR #38) */
export const SESSION_EXPIRED_NOTICE = '로그인이 만료됐어요. 쓰던 내용을 복사해 두고 다시 로그인해 주세요.'
export const TAGS_FULL_HINT = `태그는 ${TAGS_MAX}개까지 넣을 수 있어요`

const numberFormat = new Intl.NumberFormat('ko-KR')

export type CounterTone = 'normal' | 'warning' | 'over'

export function bodyCounter(length: number): { text: string; tone: CounterTone; overMessage: string | null } {
  const tone: CounterTone = length > NOTE_BODY_MAX ? 'over' : length >= BODY_WARN_FROM ? 'warning' : 'normal'
  return {
    text: `${numberFormat.format(length)} / ${numberFormat.format(NOTE_BODY_MAX)}`,
    tone,
    overMessage: tone === 'over' ? `${numberFormat.format(NOTE_BODY_MAX)}자까지 쓸 수 있어요` : null,
  }
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/**
 * 입력 글자를 태그로 더한다. 쉼표로 여러 개를 한 번에 넣을 수 있다.
 * - 앞뒤 공백을 지우고 빈 것은 버린다. 30자를 넘는 것은 30자로 자르지 않고 버린다(서버도 거부).
 * - 이미 있는 태그와 대소문자 무시로 같으면 더하지 않는다.
 * - 기존 태그(자동 완성 목록)와 대소문자 무시로 같으면 그 표시 이름을 쓴다(서버와 같은 결과를 미리 보여 줌).
 * - 10개가 차면 나머지는 버린다.
 */
export function addTags(current: string[], raw: string, known: readonly TagItem[] = []): string[] {
  const next = [...current]
  for (const piece of raw.split(',')) {
    const name = piece.trim()
    if (!name || name.length > TAG_MAX_LENGTH) continue
    if (next.length >= TAGS_MAX) break
    if (next.some((t) => sameName(t, name))) continue
    next.push(known.find((k) => sameName(k.name, name))?.name ?? name)
  }
  return next
}

/**
 * 자동 완성 후보(DESIGN 3.3): 한 글자부터, 대소문자 무시로 입력을 포함하는 기존 태그 중
 * 이미 넣은 것은 빼고 노트 수 많은 순(같으면 이름순) 최대 5개.
 */
export function suggestTags(all: readonly TagItem[], query: string, current: readonly string[]): TagItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return all
    .filter((t) => t.name.toLowerCase().includes(q) && !current.some((c) => sameName(c, t.name)))
    .sort((a, b) => b.noteCount - a.noteCount || a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
    .slice(0, SUGGESTION_LIMIT)
}

export type NoteField = 'title' | 'body' | 'tags'
export type FieldErrors = Partial<Record<NoteField, string>>

/** 저장 전 화면 검증: 빈 제목·빈 본문(공백만 포함)은 저장하지 않는다. */
export function validateNoteForm(input: { title: string; body: string }): FieldErrors {
  const errors: FieldErrors = {}
  if (!input.title.trim()) errors.title = TITLE_REQUIRED
  if (!input.body.trim()) errors.body = BODY_REQUIRED
  return errors
}

/**
 * 서버 400 VALIDATION의 fields를 화면 필드 문구로 바꾼다. 필수 항목은 DESIGN 3.3 문구로, 그 밖은 서버 문구를 그대로.
 * 화면에 없는 필드만 왔으면 빈 객체(호출한 쪽이 일반 저장 실패로 다룬다).
 */
export function fieldErrorsFromServer(fields: Record<string, string> | null | undefined): FieldErrors {
  const out: FieldErrors = {}
  if (!fields) return out
  for (const key of ['title', 'body', 'tags'] as const) {
    const msg = fields[key]
    if (typeof msg !== 'string' || !msg) continue
    if (msg === '필수 항목' && key === 'title') out.title = TITLE_REQUIRED
    else if (msg === '필수 항목' && key === 'body') out.body = BODY_REQUIRED
    else out[key] = key === 'tags' ? `태그: ${msg}` : msg
  }
  return out
}

export interface NoteFormValues {
  title: string
  body: string
  tags: string[]
}

/** 처음 값과 비교해 바뀐 내용이 있는지(이탈 경고). 새 노트는 처음 값이 모두 빈 값이다. */
export function isDirty(initial: NoteFormValues, current: NoteFormValues & { tagDraft?: string }): boolean {
  return (
    initial.title !== current.title ||
    initial.body !== current.body ||
    initial.tags.length !== current.tags.length ||
    initial.tags.some((t, i) => t !== current.tags[i]) ||
    !!current.tagDraft?.trim()
  )
}
