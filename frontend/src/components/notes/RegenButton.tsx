import type { AiUsage } from '../../api/types'
import { regenRemaining } from '../../lib/summary'
import { Button, type ButtonVariant } from '../ui'

export const REGEN_EXHAUSTED_TEXT = '오늘 다시 만들기를 다 썼어요'

/**
 * 재생성 횟수에 세는 버튼 + 바로 아래 "오늘 다시 만들기 N번 남음"(DESIGN 3.4, 요약·퀴즈 합산).
 * 남은 횟수가 0이거나 요청 시점 429 REGEN을 받았으면(rejected) 버튼 비활성 + "오늘 다시 만들기를 다 썼어요".
 * usage를 못 읽었으면 횟수 줄 없이 버튼만 둔다(서버가 막으면 429 안내가 뜬다).
 * 요약 "다시 생성"과 퀴즈 "퀴즈 다시 만들기"·"다시 시도"(quiz가 있을 때)가 같이 쓴다.
 */
export function RegenButton({
  label,
  usage,
  rejected,
  loading,
  disabled,
  variant = 'secondary',
  onClick,
}: {
  label: string
  usage: AiUsage | undefined
  rejected: boolean
  loading: boolean
  /** 다른 요청이 진행 중일 때 등, 횟수와 상관없이 잠시 막기 */
  disabled?: boolean
  variant?: ButtonVariant
  onClick: () => void
}) {
  const remaining = usage ? regenRemaining(usage) : null
  const exhausted = rejected || remaining === 0
  return (
    <div>
      <Button variant={variant} loading={loading} disabled={exhausted || disabled} onClick={onClick}>
        {label}
      </Button>
      {(exhausted || remaining !== null) && (
        <p className="mt-1.5 text-caption text-text-muted">
          {exhausted ? REGEN_EXHAUSTED_TEXT : `오늘 다시 만들기 ${remaining}번 남음`}
        </p>
      )}
    </div>
  )
}
