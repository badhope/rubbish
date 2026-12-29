import { createFileRoute, redirect } from '@tanstack/react-router'
import { movedDepartment } from '@/sec6/moved'

/** Readers see six sections. The six departments became topics inside them, and this address leads to every work. */
export const Route = createFileRoute('/departments/')({
  beforeLoad: ({ location }) => { throw redirect({ ...movedDepartment(location.pathname)!, replace: true }) },
})
