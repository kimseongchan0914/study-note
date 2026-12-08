import { useEffect, useState } from 'react'

/**
 * `active`가 `ms` 넘게 계속 true면 true가 된다. active가 false가 되면 바로 false.
 * 예: 첫 요청이 3초 넘게 걸리면 "서버를 깨우는 중" 안내(DESIGN 3.2).
 */
export function useDelayedFlag(active: boolean, ms: number): boolean {
  const [elapsed, setElapsed] = useState(false)
  useEffect(() => {
    if (!active) return
    const t = window.setTimeout(() => setElapsed(true), ms)
    return () => {
      window.clearTimeout(t)
      setElapsed(false)
    }
  }, [active, ms])
  return active && elapsed
}
