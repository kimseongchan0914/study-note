/**
 * 이미지 박스의 "원본 열기" 링크로 만들 수 있는 주소인지. sanitize가 이미 위험한 src를 지우지만,
 * 링크로 바꾸는 곳이라 여기서도 http(s)만 다시 확인한다(javascript:·data:·vbscript:·상대 경로는 링크 없음).
 */
export function safeImageHref(src: unknown): string | null {
  if (typeof src !== 'string' || !src.trim()) return null
  try {
    const url = new URL(src.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}
