import { describe, expect, it } from 'vitest'
import { isSafeNext, loginPathFor, safeNext } from './safeNext'

describe('isSafeNext (API.md §2)', () => {
  it.each(['/', '/notes/3', '/notes/3/quiz?x=1#a', '/?tag=JPA', '/notes/%2F%2Fevil'])('허용: %s', (p) => {
    expect(isSafeNext(p)).toBe(true)
  })

  it.each([
    ['//evil.com', '프로토콜 상대 URL'],
    ['///evil.com', '슬래시 3개'],
    ['/\\evil.com', '백슬래시(브라우저가 //로 해석)'],
    ['\\\\evil.com', '백슬래시 2개'],
    ['https://evil.com', '절대 URL'],
    ['javascript:alert(1)', 'javascript 스킴'],
    ['notes/3', '상대 경로'],
    ['', '빈 문자열'],
    ['/notes\n/3', '줄바꿈'],
    ['/\t/evil.com', '탭(브라우저가 제거해 //가 됨)'],
    ['/notes\u0000', 'NUL'],
    ['/notes\u007f', 'DEL'],
  ])('거부: %s (%s)', (p) => {
    expect(isSafeNext(p)).toBe(false)
  })

  it.each([null, undefined, 42, ['/a']])('문자열이 아니면 거부: %s', (v) => {
    expect(isSafeNext(v)).toBe(false)
  })
})

describe('safeNext', () => {
  it('안전하면 그대로, 아니면 "/"', () => {
    expect(safeNext('/notes/1')).toBe('/notes/1')
    expect(safeNext('//evil.com')).toBe('/')
    expect(safeNext(null)).toBe('/')
  })
})

describe('safeNext: 로그인 화면으로 가는 next는 "/"', () => {
  it.each(['/login', '/login?next=%2Fnotes%2F1', '/login/', '/login/extra', '/login#x', '/LOGIN'])('%s → "/"', (p) => {
    expect(safeNext(p)).toBe('/')
  })
  it.each(['/loginx', '/logins', '/notes/login', '/?q=/login'])('경계: %s 는 그대로', (p) => {
    expect(safeNext(p)).toBe(p)
  })
})

describe('loginPathFor', () => {
  it('현재 경로가 로그인 화면이면 next를 붙이지 않는다', () => {
    expect(loginPathFor('/login?next=%2Fnotes')).toBe('/login')
  })

  it('현재 경로를 인코딩해 next로 붙인다', () => {
    expect(loginPathFor('/notes/3/quiz')).toBe('/login?next=%2Fnotes%2F3%2Fquiz')
  })
  it('"/"면 next를 붙이지 않는다', () => {
    expect(loginPathFor('/')).toBe('/login')
  })
  it('안전하지 않은 경로면 next를 붙이지 않는다', () => {
    expect(loginPathFor('//evil.com')).toBe('/login')
  })
})
