import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import { IconButton } from './TopBar'

/** 상단 바 오른쪽 메뉴(☰). 지금은 로그아웃만 있다(DESIGN 3.2). */
export function AppMenu() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function logout() {
    setBusy(true)
    try {
      await api.post<void>('/auth/logout')
    } catch {
      // 세션이 이미 없어도 로그인 화면으로 보낸다.
    } finally {
      queryClient.clear()
      setBusy(false)
      setOpen(false)
      navigate('/login', { replace: true })
    }
  }

  return (
    <div ref={ref} className="relative">
      <IconButton label="메뉴" onClick={() => setOpen((v) => !v)}>
        ☰
      </IconButton>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1 min-w-[160px] rounded-control border border-border bg-bg p-1 shadow-float">
          <button
            type="button"
            onClick={logout}
            disabled={busy}
            className="flex h-touch w-full items-center rounded-control px-3 text-left text-small hover:bg-surface disabled:opacity-40"
          >
            로그아웃
          </button>
        </div>
      )}
    </div>
  )
}
