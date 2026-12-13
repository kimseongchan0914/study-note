import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Banner, Button, Chip, Dialog, InputChip, Skeleton } from '.'

afterEach(() => {
  vi.useRealTimers()
})

describe('Button', () => {
  it('loading이면 비활성 + aria-busy, 글자는 유지', () => {
    render(<Button loading>저장</Button>)
    const btn = screen.getByRole('button', { name: '저장' })
    expect(btn).toBeDisabled()
    expect(btn).toHaveAttribute('aria-busy', 'true')
  })
  it('기본 type은 button(폼 실수 제출 방지), lg는 48px', () => {
    render(<Button size="lg">다음</Button>)
    const btn = screen.getByRole('button', { name: '다음' })
    expect(btn).toHaveAttribute('type', 'button')
    expect(btn.className).toContain('h-tap')
  })
})

describe('Chip', () => {
  it('필터 칩은 aria-pressed로 선택 상태를 알린다', () => {
    render(<Chip label="JPA" count={5} selected />)
    expect(screen.getByRole('button', { name: /JPA/ })).toHaveAttribute('aria-pressed', 'true')
  })
  it('입력 칩의 ×는 이름이 있는 삭제 버튼', async () => {
    const onRemove = vi.fn()
    render(<InputChip label="Spring" onRemove={onRemove} />)
    await userEvent.click(screen.getByRole('button', { name: 'Spring 태그 삭제' }))
    expect(onRemove).toHaveBeenCalledOnce()
  })
  it('보이는 칩은 32px, 필터 칩과 ×는 누르는 영역을 44px로 넓힌다(DESIGN 5장 터치 최소)', () => {
    render(
      <>
        <Chip label="JPA" />
        <InputChip label="Spring" onRemove={() => {}} />
      </>,
    )
    for (const btn of [screen.getByRole('button', { name: 'JPA' }), screen.getByRole('button', { name: 'Spring 태그 삭제' })]) {
      expect(btn.className).toContain('h-8')
      expect(btn.className).toContain('relative')
      expect(btn.className).toContain('before:h-touch')
      expect(btn.className).toContain('before:min-w-touch')
    }
  })
})

describe('Skeleton', () => {
  it('300ms 전에는 보이지 않고 그 뒤에 보인다', () => {
    vi.useFakeTimers()
    render(<Skeleton lines={3} />)
    expect(screen.queryByRole('status')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(299)
    })
    expect(screen.queryByRole('status')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByRole('status', { name: '불러오는 중' })).toBeInTheDocument()
  })
})

describe('Banner', () => {
  it('danger는 alert, live면 aria-live polite, 닫기 버튼', async () => {
    const onClose = vi.fn()
    const { rerender } = render(<Banner tone="danger">실패</Banner>)
    expect(screen.getByRole('alert')).toHaveTextContent('실패')
    rerender(
      <Banner tone="info" live onClose={onClose}>
        새 퀴즈가 준비됐어요.
      </Banner>,
    )
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite')
    await userEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})

function DialogHarness({ onConfirm = () => {} }: { onConfirm?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>삭제</button>
      <Dialog
        open={open}
        title="노트를 지울까요?"
        description="이 노트와 요약·퀴즈·점수 기록이 모두 지워져요"
        confirmLabel="삭제"
        tone="danger"
        onConfirm={onConfirm}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

describe('Dialog', () => {
  it('열리면 취소에 포커스, Tab은 안에서 돌고, Esc로 닫히면 연 버튼으로 포커스가 돌아간다', async () => {
    const user = userEvent.setup()
    render(<DialogHarness />)
    const opener = screen.getByRole('button', { name: '삭제' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: '노트를 지울까요?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('이 노트와 요약·퀴즈·점수 기록이 모두 지워져요')
    expect(screen.getByRole('button', { name: '취소' })).toHaveFocus()

    await user.tab()
    const confirm = screen.getAllByRole('button', { name: '삭제' }).find((b) => dialog.contains(b))!
    expect(confirm).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: '취소' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(confirm).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('확인 버튼은 onConfirm을 부른다', async () => {
    const onConfirm = vi.fn()
    render(<DialogHarness onConfirm={onConfirm} />)
    await userEvent.click(screen.getByRole('button', { name: '삭제' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.click(screen.getAllByRole('button', { name: '삭제' }).find((b) => dialog.contains(b))!)
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('tone="danger"면 확인 버튼은 채운 danger(배경 danger, 흰 글자, 파란 primary가 아님)', async () => {
    render(<DialogHarness />)
    await userEvent.click(screen.getByRole('button', { name: '삭제' }))
    const dialog = screen.getByRole('dialog')
    const confirm = screen.getAllByRole('button', { name: '삭제' }).find((b) => dialog.contains(b))!
    expect(confirm).toHaveClass('bg-danger', 'text-white')
    expect(confirm).not.toHaveClass('bg-primary')
    expect(confirm).not.toHaveClass('border-danger/40')
  })
})
