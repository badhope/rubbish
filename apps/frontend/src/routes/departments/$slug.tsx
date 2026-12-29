import { createFileRoute, redirect } from '@tanstack/react-router'
import { movedDepartment } from '@/sec6/moved'

/** A former department's page leads to the section its works are in now. */
export const Route = createFileRoute('/departments/$slug')({
  beforeLoad: ({ location }) => { throw redirect({ ...movedDepartment(location.pathname)!, replace: true }) },
})
