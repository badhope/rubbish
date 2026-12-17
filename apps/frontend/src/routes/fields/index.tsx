import { createFileRoute } from '@tanstack/react-router'
import { useDisciplines } from '@/hooks/api/use-modules'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { FieldAtlas } from '@/components/fields/field-atlas'
import { FIELD_INDEX_META, usePageMeta } from '@/lib/page-meta'

export const Route = createFileRoute('/fields/')({
  component: FieldsIndexPage,
})

function FieldsIndexPage() {
  usePageMeta(FIELD_INDEX_META)
  const disciplines = useDisciplines()

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="方向"
        description="按学科方向翻作品。每个方向都不是分类柜，只是一条可以顺着走的线索。"
      />
      {disciplines.isPending ? (
        <LoadingSkeleton rows={6} />
      ) : disciplines.isError ? (
        <ErrorState message="学科方向没加载出来" onRetry={() => void disciplines.refetch()} />
      ) : (
        <FieldAtlas disciplines={disciplines.data ?? []} />
      )}
    </div>
  )
}
