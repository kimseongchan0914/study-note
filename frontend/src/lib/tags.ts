/** 태그는 대소문자 무시로 같다(API.md §3). */
export function sameTag(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase()
}
