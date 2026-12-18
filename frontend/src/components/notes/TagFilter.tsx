import { useQuery } from '@tanstack/react-query'
import { queries } from '../../api/queries'
import { sameTag } from '../../lib/tags'
import { Chip } from '../ui'

interface TagFilterProps {
  /** URL ?tag= 값(없으면 전체) */
  selected: string | null
  onSelect: (tag: string | null) => void
}

/**
 * 태그 칩 줄(DESIGN 3.2): "전체" + 태그별 칩(이름·노트 수). GET /api/tags는 이미 이름순이다.
 * 휴대폰은 한 줄 가로 스크롤(이 줄만), PC는 줄바꿈. 태그를 불러오지 못하면 "전체"만 보인다.
 */
export function TagFilter({ selected, onSelect }: TagFilterProps) {
  const { data } = useQuery(queries.tags())
  const tags = data?.items ?? []

  return (
    <div
      role="group"
      aria-label="태그로 거르기"
      // py-1.5: 가로 스크롤 줄은 세로로도 잘리므로 칩의 44px 누르는 영역(위아래 6px)이 들어갈 여백. PC 줄 간격 12px.
      className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] pc:mx-0 pc:flex-wrap pc:gap-y-3 pc:overflow-visible pc:px-0"
    >
      <Chip label="전체" selected={!selected} onClick={() => onSelect(null)} />
      {tags.map((t) => {
        const on = sameTag(t.name, selected)
        return (
          <Chip
            key={t.name}
            label={t.name}
            count={t.noteCount}
            selected={on}
            onClick={() => onSelect(on ? null : t.name)}
          />
        )
      })}
    </div>
  )
}
