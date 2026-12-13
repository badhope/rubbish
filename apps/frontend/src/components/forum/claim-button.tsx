import { QuestionSignalButton } from './question-signal-button'

/** 「我来写」：不是抢答，也不是投票，只是告诉作者有人愿意接棒。 */
export function ClaimButton({
  topicId,
  count,
  active,
  className,
}: {
  topicId: number
  count: number
  active: boolean
  className?: string
}) {
  return (
    <QuestionSignalButton
      kind="claim"
      topicId={topicId}
      count={count}
      active={active}
      className={className}
    />
  )
}
