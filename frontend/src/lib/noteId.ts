/** "/notes/:id" 등의 id. 숫자가 아니면 null(없는 노트로 보여 준다). */
export function parseNoteId(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,15}$/.test(raw)) return null
  const n = Number(raw)
  return n > 0 ? n : null
}
