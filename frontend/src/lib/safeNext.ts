/**
 * 로그인 후 이동할 `next` 경로 검사(API.md §2, v1.1).
 * 허용: "/"로 시작하고, "//"로 시작하지 않고, 백슬래시(\)·제어 문자가 없는 경로.
 * 이 함수는 검사만 한다. 실제 이동은 React Router navigate로만 한다(window.location 금지).
 */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/

export function isSafeNext(next: unknown): next is string {
  if (typeof next !== 'string' || next.length === 0) return false
  if (!next.startsWith('/')) return false
  if (next.startsWith('//')) return false
  if (next.includes('\\')) return false
  if (CONTROL_CHARS.test(next)) return false
  return true
}

/** "/login", "/login?…", "/login#…", "/login/…" — 로그인 뒤 다시 로그인 화면으로 가는 경로. */
function isLoginPath(path: string): boolean {
  return /^\/login(?:[/?#]|$)/i.test(path)
}

/** 안전하지 않거나 로그인 화면이면 "/"를 돌려준다(로그인 → 로그인 되돌이 방지). */
export function safeNext(next: unknown): string {
  return isSafeNext(next) && !isLoginPath(next) ? next : '/'
}

/** 401일 때 보낼 로그인 경로. 현재 경로가 안전하고 "/"가 아닐 때만 next를 붙인다. */
export function loginPathFor(currentPath: string): string {
  if (!isSafeNext(currentPath) || currentPath === '/' || isLoginPath(currentPath)) return '/login'
  return `/login?next=${encodeURIComponent(currentPath)}`
}
