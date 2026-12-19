import { createFileRoute } from '@tanstack/react-router'
import { PracticeRoute } from '@/practice/PracticeRoute'

export const Route = createFileRoute('/practice/$')({
  component: PracticeRoute,
})
