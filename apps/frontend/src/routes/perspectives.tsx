import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/perspectives')({
  component: PerspectivesLayout,
})

function PerspectivesLayout() {
  return <Outlet />
}
