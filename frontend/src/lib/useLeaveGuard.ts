import { useCallback, useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'

/**
 * 바뀐 내용이 있을 때만 나가기를 막는다(DESIGN 3.3).
 * - 앱 안 이동(뒤로 버튼·링크·브라우저 뒤로): React Router useBlocker → 화면이 모달을 띄우고 proceed/reset.
 * - 새로고침·탭 닫기·주소 직접 이동: beforeunload(브라우저 기본 확인창, 문구는 브라우저가 정한다).
 * 저장·삭제가 끝나 일부러 이동할 때는 allowLeave()를 먼저 불러 막지 않는다.
 */
export function useLeaveGuard(dirty: boolean) {
  const bypass = useRef(false)
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      !bypass.current &&
      (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  )

  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (bypass.current) return
      e.preventDefault()
      // 오래된 브라우저는 returnValue가 있어야 확인창을 띄운다.
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const allowLeave = useCallback(() => {
    bypass.current = true
  }, [])

  return { blocker, allowLeave }
}
