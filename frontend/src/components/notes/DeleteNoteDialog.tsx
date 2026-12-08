import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api, isApiError } from '../../api/client'
import { queryKeys } from '../../api/queries'
import { describeError } from '../../lib/errors'
import type { ToastLocationState } from '../../lib/useFlashToast'
import { Dialog } from '../ui'

export const DELETE_TITLE = '노트를 지울까요?'
export const DELETE_DESCRIPTION = '이 노트와 요약·퀴즈·점수 기록이 모두 지워져요'
export const DELETED_TOAST = '노트를 지웠어요'

/**
 * 노트 삭제(DELETE /api/notes/{id}, API.md §3·§8). 상세 더보기와 수정 화면 하단 "노트 삭제"가 같이 쓴다.
 * 확인 모달 → 지우면 목록으로 이동 + 토스트. 이미 지워진 노트(404)도 지운 것과 같이 다룬다.
 * beforeLeave: 목록으로 이동하기 직전에 부른다(수정 화면의 이탈 경고 끄기).
 */
export function useDeleteNote(id: number | null, opts: { beforeLeave?: () => void } = {}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)

  function finish() {
    setOpen(false)
    // 상세 캐시는 지우지 않는다(지우면 아직 붙어 있는 화면이 다시 불러 404를 낸다). 목록·태그만 새로 읽게 한다.
    void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll })
    void queryClient.invalidateQueries({ queryKey: queryKeys.tags })
    opts.beforeLeave?.()
    const state: ToastLocationState = { toast: DELETED_TOAST }
    navigate('/', { replace: true, state })
  }

  const remove = useMutation({
    mutationFn: () => api.delete(`/notes/${id}`),
    onSuccess: () => finish(),
    onError: (e) => {
      if (isApiError(e) && e.code === 'NOT_FOUND') finish()
    },
  })

  return {
    openConfirm: () => {
      remove.reset()
      setOpen(true)
    },
    dialog: (
      <Dialog
        open={open}
        title={DELETE_TITLE}
        description={
          <>
            {DELETE_DESCRIPTION}
            {remove.isError && (
              <span role="alert" className="mt-2 block text-danger">
                {describeError(remove.error).message}
              </span>
            )}
          </>
        }
        confirmLabel="삭제"
        tone="danger"
        confirmLoading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => {
          if (!remove.isPending) setOpen(false)
        }}
      />
    ),
  }
}
