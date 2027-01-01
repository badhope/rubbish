import { createFileRoute } from '@tanstack/react-router'
import { InstitutionDirectoryPage } from '@/components/departments/institution-pages'

/** Six departments and the directly attached Special Academy. */
export const Route = createFileRoute('/departments/')({
  component: InstitutionDirectoryPage,
})
