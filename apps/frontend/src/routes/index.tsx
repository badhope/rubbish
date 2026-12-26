import { createFileRoute } from '@tanstack/react-router'

import { HomeImmersive } from '@/components/home/home-immersive'
import { useResources } from '@/hooks/api/use-modules'
import { usePublicReadAccess } from '@/hooks/use-public-access'
import { GuestCover } from '@/components/layout/guest-cover'
import { PageOpening } from '@/components/common/page-opening'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  const { isAuthenticated, capabilities, canRead, wallKnown } = usePublicReadAccess()

  if (isAuthenticated) return <HomeMember />
  if (!wallKnown && capabilities.isLoading) return <PageOpening />
  if (!canRead) return <GuestCover />
  return <HomeMember />
}

function HomeMember() {
  const recent = useResources({ sort: 'created_at', order: 'desc', page_size: 8 }, true, false)

  return (
    <div className="home-immersive-page">
      <div className="home-immersive-stage">
        <HomeImmersive works={recent.data?.data ?? []} />
      </div>
    </div>
  )
}
