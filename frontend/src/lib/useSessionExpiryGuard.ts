import { useEffect, useRef, useState } from 'react'
import { addUnauthenticatedInterceptor } from '../api/client'

/**
 * 입력을 지켜야 하는 동안(active, 예: 바뀐 내용이 있는 폼) 401이 오면 로그인 이동을 미룬다.
 * 처음 401에서 expiredLoginPath를 채워 화면이 안내를 한 번 띄우게 하고, 그 뒤 401은 조용히 무시한다.
 * 실제 이동은 화면이 사용자 확인(나가기) 뒤 redirectToLogin으로 한다. active가 아니면 기본 처리(바로 이동) 그대로.
 */
export function useSessionExpiryGuard(active: boolean) {
  const [expiredLoginPath, setExpiredLoginPath] = useState<string | null>(null)
  const expiredRef = useRef(false)

  useEffect(() => {
    if (!active) return
    return addUnauthenticatedInterceptor((loginPath) => {
      expiredRef.current = true
      setExpiredLoginPath((prev) => prev ?? loginPath)
      return true
    })
  }, [active])

  return { expired: expiredLoginPath !== null, expiredRef }
}
