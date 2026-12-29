import { createFileRoute, Link } from '@tanstack/react-router'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingSkeleton } from '@/components/common/state'
import { KnowledgeGraph } from '@/components/atlas/knowledge-graph'
import { useDepartmentLibrary } from '@/hooks/api/use-departments'
import { useLang } from '@/lib/i18n'

export const Route = createFileRoute('/atlas')({
  component: AtlasPage,
})

function AtlasPage() {
  const en = useLang() === 'en'
  const library = useDepartmentLibrary()
  const works = library.data?.works ?? []

  return (
    <div>
      <PageHeader
        title={en ? 'Knowledge atlas' : '主题图谱'}
        description={
          en
            ? 'See how the six archives, fields, tags and works connect. Search a node, switch to the topic skeleton, or click through to read.'
            : '看六部档案馆、方向、标签和作品怎样连在一起。可以搜一个节点、切到主题骨架，或直接点进作品与方向。'
        }
        actions={
          <Link to="/tags" className="inline-flex min-h-9 items-center rounded-md border px-3 text-[13px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">
            {en ? 'Tags & fields' : '按标签与方向找'}
          </Link>
        }
      />
      <section className="sheet">
        {library.isPending ? (
          <LoadingSkeleton rows={6} />
        ) : library.isError ? (
          <ErrorState message={en ? 'The atlas could not be loaded.' : '图谱数据没加载出来'} onRetry={() => void library.refetch()} />
        ) : (
          <KnowledgeGraph works={works} />
        )}
      </section>
    </div>
  )
}
