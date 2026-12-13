import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import type { TagItem } from '../../api/types'
import { cn } from '../../lib/cn'
import { addTags, suggestTags, TAG_MAX_LENGTH, TAGS_FULL_HINT, TAGS_MAX } from '../../lib/noteForm'
import { InputChip } from '../ui'

interface TagInputProps {
  tags: string[]
  onTagsChange: (tags: string[]) => void
  /** 아직 칩으로 만들지 않은 입력 글자(저장할 때 함께 넣는다) */
  draft: string
  onDraftChange: (draft: string) => void
  /** 자동 완성용 기존 태그(GET /api/tags). 못 읽었으면 빈 배열 */
  known: readonly TagItem[]
  error?: string | null
}

/**
 * 태그 입력(DESIGN 3.3). Enter 또는 쉼표로 칩 추가, 칩의 ×로 삭제, 빈 입력에서 Backspace는 마지막 칩 삭제.
 * 자동 완성은 ARIA combobox + listbox(위아래 화살표로 고르고 Enter, Esc로 닫기).
 * 한글 조합 중 Enter는 조합 확정이므로 칩으로 만들지 않는다.
 */
export function TagInput({ tags, onTagsChange, draft, onDraftChange, known, error }: TagInputProps) {
  const id = useId()
  const inputId = `${id}-input`
  const listId = `${id}-list`
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const full = tags.length >= TAGS_MAX

  const suggestions = useMemo(() => suggestTags(known, draft, tags), [known, draft, tags])
  const showList = open && !full && suggestions.length > 0
  const activeIndex = showList && active < suggestions.length ? active : -1

  function commit(raw: string) {
    const next = addTags(tags, raw, known)
    if (next.length !== tags.length) onTagsChange(next)
    onDraftChange('')
    setActive(-1)
  }

  function onChange(value: string) {
    // 붙여 넣기·쉼표 입력: 마지막 쉼표 앞까지는 칩으로, 뒤는 입력으로 남긴다.
    const cut = value.lastIndexOf(',')
    if (cut >= 0) {
      const next = addTags(tags, value.slice(0, cut), known)
      if (next.length !== tags.length) onTagsChange(next)
      onDraftChange(value.slice(cut + 1).trimStart())
    } else {
      onDraftChange(value)
    }
    setOpen(true)
    setActive(-1)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1))
    } else if (e.key === 'Enter') {
      // 폼 제출로 이어지지 않게 막는다. 입력이 비어 있으면 아무것도 하지 않는다.
      e.preventDefault()
      if (activeIndex >= 0) commit(suggestions[activeIndex].name)
      else if (draft.trim()) commit(draft)
    } else if (e.key === 'Escape' && showList) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      setActive(-1)
    } else if (e.key === 'Backspace' && draft === '' && tags.length > 0) {
      onTagsChange(tags.slice(0, -1))
    }
  }

  const describedBy = [hintId, error ? errorId : null].filter(Boolean).join(' ')

  return (
    <div>
      <label htmlFor={inputId} className="mb-1.5 block text-small font-semibold">
        태그
      </label>
      <div className="relative">
        <div
          // 상자 빈 곳(여백·칩 사이)을 눌러도 입력 칸으로: 보이는 입력 칸(32px)보다 넓은 48px 상자 전체가 누르는 영역(#21 P8)
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return
            e.preventDefault()
            document.getElementById(inputId)?.focus()
          }}
          className={cn(
            'flex min-h-tap cursor-text flex-wrap items-center gap-x-2 gap-y-3 rounded-control border border-border bg-bg px-2 py-1.5',
            'focus-within:border-primary focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2',
            error && 'border-danger focus-within:border-danger focus-within:ring-danger',
          )}
        >
          {tags.length > 0 && (
            <ul className="contents" aria-label="넣은 태그">
              {tags.map((t) => (
                <li key={t.toLowerCase()} className="max-w-full">
                  <InputChip label={t} onRemove={() => onTagsChange(tags.filter((x) => x !== t))} />
                </li>
              ))}
            </ul>
          )}
          <input
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            autoComplete="off"
            enterKeyHint="enter"
            maxLength={full ? undefined : TAG_MAX_LENGTH}
            disabled={full}
            value={draft}
            placeholder={full ? TAGS_FULL_HINT : tags.length ? '' : '입력 후 Enter 또는 쉼표'}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              setOpen(false)
              setActive(-1)
            }}
            // 포커스는 감싸는 상자(focus-within)가 보여 주므로 입력 칸 자체의 링은 끈다.
            className="h-8 min-w-[8rem] flex-1 bg-transparent px-1 focus-visible:ring-0 focus-visible:ring-offset-0 text-body text-text outline-none placeholder:text-text-subtle disabled:cursor-not-allowed"
          />
        </div>
        <ul
          id={listId}
          role="listbox"
          aria-label="태그 자동 완성"
          hidden={!showList}
          className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-control border border-border bg-bg p-1 shadow-float"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.name}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              // 입력 칸의 blur(목록 닫힘)보다 먼저 고른다.
              onMouseDown={(e) => {
                e.preventDefault()
                commit(s.name)
              }}
              className={cn(
                'flex h-touch cursor-pointer items-center justify-between gap-2 rounded-control px-3 text-small',
                i === activeIndex ? 'bg-primary-soft text-primary' : 'hover:bg-surface',
              )}
            >
              <span className="truncate">{s.name}</span>
              <span className="shrink-0 text-caption text-text-muted">{s.noteCount}</span>
            </li>
          ))}
        </ul>
      </div>
      <p id={hintId} className="mt-1 text-caption text-text-muted">
        {full ? TAGS_FULL_HINT : `${tags.length}/${TAGS_MAX}`}
      </p>
      {error && (
        <p id={errorId} className="mt-1 text-small text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
