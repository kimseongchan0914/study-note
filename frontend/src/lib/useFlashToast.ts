import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** 다른 화면이 이동하며 넘긴 토스트(location.state.toast). 예: 삭제 후 목록 "노트를 지웠어요", 저장 후 상세 */
export interface ToastLocationState {
  toast?: string
}

/**
 * location.state.toast를 한 번만 꺼내 보여 준다. 새로고침·뒤로 가기에서 다시 뜨지 않게 history state를 비운다.
 */
export function useFlashToast() {
  const location = useLocation()
  const navigate = useNavigate()
  // 화면이 처음 그려질 때만 읽는다(토스트를 넘기는 이동은 모두 다른 화면으로 가므로 새로 마운트된다).
  const [toast, setToast] = useState<string | null>(() => (location.state as ToastLocationState | null)?.toast ?? null)

  useEffect(() => {
    if ((location.state as ToastLocationState | null)?.toast) {
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: null })
    }
  }, [location, navigate])

  const closeToast = useCallback(() => setToast(null), [])
  return { toast, setToast, closeToast }
}
