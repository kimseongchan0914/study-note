import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answersKey, clearAnswers, loadAnswers, saveAnswers } from './quizAnswers'

beforeEach(() => sessionStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('퀴즈 답 sessionStorage(퀴즈 id별)', () => {
  it('저장한 값을 그대로 읽고, 퀴즈마다 키가 다르다', () => {
    saveAnswers(31, { answers: [1, null, 3], index: 2 })
    expect(loadAnswers(31, 3)).toEqual({ answers: [1, null, 3], index: 2 })
    expect(loadAnswers(32, 3)).toEqual({ answers: [null, null, null], index: 0 })
    expect(answersKey(31)).not.toBe(answersKey(32))
  })

  it('지우면 빈 답', () => {
    saveAnswers(31, { answers: [0, 0, 0], index: 1 })
    clearAnswers(31)
    expect(sessionStorage.getItem(answersKey(31))).toBeNull()
    expect(loadAnswers(31, 3).answers).toEqual([null, null, null])
  })

  it('문항 수가 다르거나 깨진 값이면 빈 답, 범위 밖 보기 번호·index는 바로잡는다', () => {
    sessionStorage.setItem(answersKey(1), JSON.stringify({ answers: [1, 2], index: 0 }))
    expect(loadAnswers(1, 3)).toEqual({ answers: [null, null, null], index: 0 })
    sessionStorage.setItem(answersKey(2), '{')
    expect(loadAnswers(2, 2)).toEqual({ answers: [null, null], index: 0 })
    sessionStorage.setItem(answersKey(3), JSON.stringify({ answers: [7, -1, 2.5, 3], index: 99 }))
    expect(loadAnswers(3, 4)).toEqual({ answers: [null, null, null, 3], index: 3 })
  })

  it('저장소 접근이 예외를 던져도 조용히 넘어간다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('x')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('x')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('x')
    })
    expect(() => saveAnswers(1, { answers: [0], index: 0 })).not.toThrow()
    expect(loadAnswers(1, 1)).toEqual({ answers: [null], index: 0 })
    expect(() => clearAnswers(1)).not.toThrow()
  })
})
