import { createFileRoute, notFound } from '@tanstack/react-router'
import { InstitutionDetailPage } from '@/components/departments/institution-pages'
import { institutionBySlug } from '@/lib/departments'

/** A department page, or the Special Academy; unknown slugs return the 404 page. */
export const Route = createFileRoute('/departments/$slug')({
  beforeLoad: ({ params }) => {
    if (!institutionBySlug(params.slug)) throw notFound()
  },
  component: DepartmentPage,
})

function DepartmentPage() {
  const { slug } = Route.useParams()
  return <InstitutionDetailPage key={slug} slug={slug} />
}
