import { describe, expect, it } from 'vitest'
import {
  addTags,
  bodyCounter,
  fieldErrorsFromServer,
  isDirty,
  suggestTags,
  validateNoteForm,
} from './noteForm'

describe('bodyCounter(UTF-16 길이)', () => {
  it.each([
    [0, '0 / 20,000', 'normal'],
    [17_999, '17,999 / 20,000', 'normal'],
    [18_000, '18,000 / 20,000', 'warning'],
    [19_999, '19,999 / 20,000', 'warning'],
    [20_000, '20,000 / 20,000', 'warning'],
    [20_001, '20,001 / 20,000', 'over'],
  ] as const)('%d자 → "%s" %s', (len, text, tone) => {
    const c = bodyCounter(len)
    expect(c.text).toBe(text)
    expect(c.tone).toBe(tone)
    expect(c.overMessage).toBe(tone === 'over' ? '20,000자까지 쓸 수 있어요' : null)
  })

  it('이모지는 2로 센다(서버와 같은 기준)', () => {
    expect(bodyCounter('😀'.length).text).toBe('2 / 20,000')
  })
})

describe('addTags', () => {
  const known = [{ name: 'JPA', noteCount: 4 }]
  it('쉼표로 여러 개, 공백 제거, 대소문자 무시 중복 제거, 기존 표시 이름 사용', () => {
    expect(addTags(['Spring'], ' jpa , spring,New,, new ', known)).toEqual(['Spring', 'JPA', 'New'])
  })
  it('30자는 넣고 31자는 버린다', () => {
    const t30 = 'a'.repeat(30)
    expect(addTags([], t30)).toEqual([t30])
    expect(addTags([], 'a'.repeat(31))).toEqual([])
  })
  it('10개가 차면 더 넣지 않는다', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `t${i}`)
    expect(addTags(nine, 'x,y,z')).toEqual([...nine, 'x'])
    expect(addTags([...nine, 'x'], 'y')).toHaveLength(10)
  })
})

describe('suggestTags', () => {
  const all = [
    { name: 'Java', noteCount: 1 },
    { name: 'JPA', noteCount: 5 },
    { name: 'javascript', noteCount: 3 },
    { name: 'Jackson', noteCount: 3 },
    { name: 'Jetty', noteCount: 2 },
    { name: 'JUnit', noteCount: 4 },
    { name: 'Spring', noteCount: 9 },
  ]
  it('한 글자부터, 대소문자 무시, 노트 수 많은 순(같으면 이름순) 최대 5개', () => {
    expect(suggestTags(all, 'j', []).map((t) => t.name)).toEqual(['JPA', 'JUnit', 'Jackson', 'javascript', 'Jetty'])
  })
  it('빈 입력이면 없음, 이미 넣은 태그는 뺀다', () => {
    expect(suggestTags(all, ' ', [])).toEqual([])
    expect(suggestTags(all, 'J', ['jpa', 'JUNIT']).map((t) => t.name)).toEqual(['Jackson', 'javascript', 'Jetty', 'Java'])
  })
})

describe('검증 문구', () => {
  it('빈 제목·공백뿐인 본문은 DESIGN 3.3 문구', () => {
    expect(validateNoteForm({ title: ' ', body: ' \n' })).toEqual({ title: '제목을 입력해 주세요', body: '본문을 입력해 주세요' })
    expect(validateNoteForm({ title: 'a', body: 'b' })).toEqual({})
  })
  it('서버 VALIDATION fields → 화면 문구(필수는 DESIGN 문구, 그 밖은 서버 문구, 모르는 필드는 버림)', () => {
    expect(
      fieldErrorsFromServer({ title: '필수 항목', body: '필수 항목', tags: '10개 이하', size: '1~50' }),
    ).toEqual({ title: '제목을 입력해 주세요', body: '본문을 입력해 주세요', tags: '태그: 10개 이하' })
    expect(fieldErrorsFromServer({ title: '200자 이하' })).toEqual({ title: '200자 이하' })
    expect(fieldErrorsFromServer(null)).toEqual({})
  })
})

describe('isDirty', () => {
  const initial = { title: 't', body: 'b', tags: ['A'] }
  it('처음 값과 같으면 false, 하나라도 다르거나 태그 입력 중이면 true', () => {
    expect(isDirty(initial, { ...initial, tags: ['A'] })).toBe(false)
    expect(isDirty(initial, { ...initial, title: 't2' })).toBe(true)
    expect(isDirty(initial, { ...initial, tags: [] })).toBe(true)
    expect(isDirty(initial, { ...initial, tagDraft: 'x' })).toBe(true)
    expect(isDirty(initial, { ...initial, tagDraft: '  ' })).toBe(false)
  })
})
