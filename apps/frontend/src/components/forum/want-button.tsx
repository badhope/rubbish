import { QuestionSignalButton } from './question-signal-button'

/** 「同问」：列表和栏目页共用，避免两处对“已同问”的判断走偏。 */
export function WantButton({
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
      kind="want"
      topicId={topicId}
      count={count}
      active={active}
      className={className}
    />
  )
}
