import { useState } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BookMarked, ChevronDown, Layers3, UserRound } from 'lucide-react'
import { api } from '@/lib/api'
import { PageHeader } from '@/components/common/page-header'
import { BrowseHubTabs } from '@/components/catalog/browse-hub-tabs'
import { SectionHeading } from '@/components/common/section-heading'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import { Pagination } from '@/components/common/pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { usePublicReadingLists } from '@/hooks/api/use-modules'
import { issueNo, issueIntro, issueTitle, sortCollections } from '@/lib/issue-meta'
import { useLang } from '@/lib/i18n'
import type { ReadingListResponse } from '@/lib/types'

export const Route = createFileRoute('/issues')({
  component: CollectionsPage,
})

interface IssueSummary {
  issue: string
  article_count: number
  first_year: number | null
  last_year: number | null
}

interface VolumeSummary {
  volume: string
  issue_count: number
  article_count: number
  issues: IssueSummary[]
}

interface VolumeStats {
  data: VolumeSummary[]
  current_volume?: string | null
  current_issue?: string | null
}

interface CollectionRow extends IssueSummary {
  volume: string
}

interface ReaderTabSearch {
  tab?: 'system' | 'reader'
  page?: number
}

function yearRange(first: number | null, last: number | null): string {
  if (first == null && last == null) return ''
  if (first == null || last == null || first === last) return String(first ?? last)
  return `${first}–${last}`
}

function shortDate(value: string, en: boolean): string {
  return new Date(value).toLocaleDateString(en ? 'en-GB' : 'zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })
}

function CollectionsPage() {
  const lang = useLang()
  const en = lang === 'en'
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as ReaderTabSearch
  const tab: 'system' | 'reader' = search.tab === 'reader' ? 'reader' : 'system'
  const page = Math.max(1, Number(search.page) || 1)
  const [showAllThemed, setShowAllThemed] = useState(false)

  const collectionsQ = useQuery({
    queryKey: ['catalog', 'volumes'],
    queryFn: async () => (await api.get<VolumeStats>('/catalog/volumes/stats')).data,
  })
  const readerQ = usePublicReadingLists(page, 12)

  const title = en ? 'Collections' : '合集'
  const volumes = (collectionsQ.data?.data ?? [])
    .filter((volume) => volume.issues.length > 0)
    .sort((a, b) => Number(a.volume) - Number(b.volume))

  // 合集不再按“卷”分栏；The volume string only stays in the URL for old links.
  // 全局按合集号排；卷只留在 URL，不再决定页面顺序。
  const collections: CollectionRow[] = sortCollections(
    volumes.flatMap((volume) =>
      volume.issues.map((issue) => ({ ...issue, volume: volume.volume })),
    ),
  )
  const readerTotal = readerQ.data?.meta.total
  const setTab = (next: 'system' | 'reader') => {
    void navigate({
      to: '/issues',
      search: next === 'reader' ? { tab: 'reader' } : {},
      replace: true,
    } as never)
  }

  // 页头（说明、按钮、页签）在加载开始就完整挂载，不能等数据回来才变高，
  // 否则手机上会把整块 .site-page 向下顶 145px，造成明显 CLS。
  const header = (
    <PageHeader
      title={title}
      back={<BrowseHubTabs />}
      description={
        en
          ? 'Reading lines arranged by subject, plus lists readers keep in public. Enter anywhere; no ranking.'
          : '站方按主题编好的阅读线，加上读者公开的书单。没有排名，从哪里进都行。'
      }
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to="/catalog">
            {en ? 'Browse works' : '去作品'}
            <ArrowRight className="ml-1 h-3.5 w-3.5" />
          </Link>
        </Button>
      }
      tabs={<div className="page-tabs" role="tablist" aria-label={en ? 'Collection type' : '合集类型'}>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'system'}
        onClick={() => setTab('system')}
      >
        {en ? 'Site collections' : '站方合集'}
        <span className="fig-n">{collectionsQ.data ? collections.length : '…'}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'reader'}
        onClick={() => setTab('reader')}
      >
        {en ? 'Reader lists' : '读者书单'}
        <span className="fig-n">{readerTotal ?? '…'}</span>
      </button>
    </div>}
    />
  )
  if (collectionsQ.isLoading) return <>{header}<LoadingSkeleton rows={4} /></>
  if (collectionsQ.isError) {
    return <>{header}<ErrorState message="合集加载失败" onRetry={() => collectionsQ.refetch()} /></>
  }

  // “第三版”是当前收稿期，不是最大期号：04–06 是其他卷的历史线，
  // 不能因为它们号更大就把 03 挤下去。
  const currentVolume = collectionsQ.data?.current_volume ?? null
  const currentIssue = collectionsQ.data?.current_issue ?? null
  const latestCollection =
    collections.find(
      (collection) =>
        currentVolume != null &&
        currentIssue != null &&
        collection.volume === currentVolume &&
        collection.issue === currentIssue,
    ) ?? collections[collections.length - 1]
  const themedCollections = collections.filter((collection) => collection !== latestCollection)
  const visibleThemed = showAllThemed ? themedCollections : themedCollections.slice(0, 3)

  return (
    <div>
        {header}

      {tab === 'system' ? (
        collections.length === 0 ? (
          <section className="sheet">
            <EmptyState
              title={en ? 'No collections yet' : '还没有合集'}
              description={
                en
                  ? 'When work goes public it falls into a collection by itself.'
                  : '作品公开后，会自己落进合集里。'
              }
            />
          </section>
        ) : (
          <section className="sheet">
            <SectionHeading
              title={en ? 'New work lands here first' : '新稿先落这里'}
              description={
                en
                  ? 'Read the newest desk first, then follow a subject line. Old lines stay folded until you ask for them.'
                  : '先读当前一版，再按主题往下。旧线默认收着，想全看再展开。'
              }
              action={
                <span className="font-mono text-[1.45rem] leading-none tabular-nums text-foreground sm:text-[1.7rem]">
                  {collections.length}
                  <span className="ml-1 text-[11px] font-normal tracking-normal text-muted-foreground">
                    {en ? 'lines' : '版'}
                  </span>
                </span>
              }
            />

            <div className="mt-2 divide-y">
              {/* 最新合集排在最上面；它是一张持续更新的桌面，不是第七本“旧刊”。 */}
              <Link
                to="/collections/$volume/$issue"
                params={{ volume: latestCollection.volume, issue: latestCollection.issue }}
                className="group grid gap-x-5 gap-y-2 py-5 transition-colors hover:text-primary sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-start sm:py-6"
              >
                <span className="flex flex-wrap items-center gap-1.5 whitespace-nowrap font-mono text-[12px] tabular-nums text-primary">
                  {en ? 'Collection' : '合集'} {issueNo(latestCollection.issue)}
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-normal tracking-normal text-primary">
                    {en ? 'current' : '当前'}
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block text-[1.45rem] font-semibold leading-snug tracking-tight sm:text-[1.6rem]">
                    {issueTitle(latestCollection.issue, lang)}
                  </span>
                  <span className="mt-1.5 block max-w-2xl text-[14px] leading-6 text-muted-foreground sm:text-[15px] sm:leading-7">
                    {issueIntro(latestCollection.issue, lang)}
                  </span>
                  <span className="mt-2 block text-[12px] text-muted-foreground">
                    {en ? `${latestCollection.article_count} pieces` : `${latestCollection.article_count} 篇`}
                    {yearRange(latestCollection.first_year, latestCollection.last_year)
                      ? ` · ${yearRange(latestCollection.first_year, latestCollection.last_year)}`
                      : ''}
                  </span>
                  {latestCollection.article_count === 0 ? (
                    <span className="mt-1.5 block text-[12px] leading-5 text-primary">
                      {en
                        ? 'No public work in this collection yet. The first piece will land here by itself.'
                        : '这一版还没有公开作品；第一篇公开后，它会自己落进这里。'}
                    </span>
                  ) : null}
                </span>
                <span className="inline-flex items-center gap-1 text-[14px] font-medium text-primary sm:pt-1">
                  {en ? 'Start here' : '从这一版读起'}
                  <ArrowRight className="h-4 w-4" />
                </span>
              </Link>

              {visibleThemed.map((item) => {
                const years = yearRange(item.first_year, item.last_year)
                return (
                  <Link
                    key={`${item.volume}-${item.issue}`}
                    to="/collections/$volume/$issue"
                    params={{ volume: item.volume, issue: item.issue }}
                    className="group grid gap-x-5 gap-y-2 py-5 transition-colors hover:text-primary sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-start sm:py-6"
                  >
                    <span className="whitespace-nowrap font-mono text-[12px] tabular-nums text-muted-foreground">
                      {en ? 'Collection' : '合集'} {issueNo(item.issue)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[1.35rem] font-semibold leading-snug tracking-tight sm:text-[1.5rem]">
                        {issueTitle(item.issue, lang)}
                      </span>
                      <span className="mt-1.5 block max-w-2xl text-[14px] leading-6 text-muted-foreground sm:text-[15px] sm:leading-7">
                        {issueIntro(item.issue, lang)}
                      </span>
                      <span className="mt-2 block text-[12px] text-muted-foreground">
                        {en ? `${item.article_count} pieces` : `${item.article_count} 篇`}
                        {years ? ` · ${years}` : ''}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[14px] text-muted-foreground group-hover:text-primary sm:pt-1">
                      {en ? 'Follow the line' : '顺着读'}
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </Link>
                )
              })}
            </div>

            {themedCollections.length > 3 ? (
              <button
                type="button"
                onClick={() => setShowAllThemed((value) => !value)}
                aria-expanded={showAllThemed}
                className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-primary"
              >
                {showAllThemed
                  ? en ? 'Show only the first three' : '只留前三条'
                  : en ? `Show the other ${themedCollections.length - 3}` : `展开其余 ${themedCollections.length - 3} 条`}
                <ChevronDown className={`h-4 w-4 transition-transform ${showAllThemed ? 'rotate-180' : ''}`} />
              </button>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4 text-[12px] leading-5 text-muted-foreground">
              <Layers3 className="h-4 w-4 shrink-0 text-primary" />
              <span>
                {en
                  ? 'Collections are a reading view inside Works; they no longer take a separate top-level entry.'
                  : '合集是“作品”里的一个读法，不再单独占一个入口；目录、发现和标签都在那里切。'}
              </span>
            </div>
          </section>
        )
      ) : (
        <section className="sheet">
          <SectionHeading
            title={en ? 'Lists people keep' : '别人攒的书单'}
            description={
              en
                ? 'Public lists kept by readers, most recently arranged first. Read the contents before following one.'
                : '读者自己攒的公开书单，按最近整理排序；先看目录，再决定跟不跟。'
            }
            action={
              <span className="font-mono text-[1.45rem] leading-none tabular-nums text-foreground sm:text-[1.7rem]">
                {readerTotal}
                <span className="ml-1 text-[11px] font-normal tracking-normal text-muted-foreground">
                  {en ? 'lists' : '份'}
                </span>
              </span>
            }
          />
          <div className="mt-2">
            <ReaderLists
              lists={readerQ.data?.data ?? []}
              totalPages={readerQ.data?.meta.total_pages ?? 0}
              page={page}
              en={en}
              isLoading={readerQ.isLoading}
              isError={readerQ.isError}
              onRetry={() => readerQ.refetch()}
              onPageChange={(next) =>
                void navigate({ to: '/issues', search: { tab: 'reader', page: next }, replace: true } as never)
              }
            />
          </div>
        </section>
      )}
    </div>
  )

}

function ReaderLists({
  lists,
  totalPages,
  page,
  en,
  isLoading,
  isError,
  onRetry,
  onPageChange,
}: {
  lists: ReadingListResponse[]
  totalPages: number
  page: number
  en: boolean
  isLoading: boolean
  isError: boolean
  onRetry: () => void
  onPageChange: (page: number) => void
}) {
  if (isLoading) return <LoadingSkeleton rows={4} />
  if (isError)
    return <ErrorState message={en ? 'Reader lists failed to load' : '读者书单加载失败'} onRetry={onRetry} />

  if (lists.length === 0) {
    return (
      <div className="pt-8">
        <EmptyState
          title={en ? 'No public reader lists yet' : '还没有公开的读者书单'}
          description={
            en
              ? 'Gather a few works in your own library and set the list to public; it will appear here.'
              : '在自己的收藏里攒一组作品，把可见性改成公开，它会出现在这里。'
          }
          action={
            <Button size="sm" asChild>
              <Link to="/me" search={{ tab: 'library' }}>
                <BookMarked className="mr-1 h-4 w-4" />
                {en ? 'Make a list' : '去整理一组'}
              </Link>
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <>
      <div className="divide-y border-b">
        {lists.map((list, index) => {
          const owner = list.owner_display_name || list.owner_username || (en ? 'A reader' : '一位读者')
          return (
            <Link
              key={list.id}
              to="/library/$listId"
              params={{ listId: String(list.id) }}
              className="group grid gap-x-5 gap-y-2 py-6 transition-colors hover:text-primary sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-start"
            >
              <span className="whitespace-nowrap font-mono text-[12px] tabular-nums text-muted-foreground">
                {en ? 'List' : '书单'} {String(index + 1 + (page - 1) * 12).padStart(2, '0')}
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[1.35rem] font-semibold leading-snug tracking-tight sm:text-[1.5rem]">{list.name}</span>
                  <Badge variant="outline" className="border-primary/25 text-[10px] text-primary">
                    {en ? 'Public' : '公开'}
                  </Badge>
                </span>
                <span className="mt-1.5 block max-w-2xl text-[14px] leading-6 text-muted-foreground sm:text-[15px] sm:leading-7">
                  {list.description ||
                    (en ? 'No note for this list yet. Read the contents first.' : '这组作品还没有写说明，先读目录。')}
                </span>
                {list.preview_items?.length ? (
                  <span className="mt-2 block truncate text-[12px] text-muted-foreground">
                    {list.preview_items.slice(0, 2).map((item) => item.title).join(' / ')}
                    {list.item_count > 2
                      ? en
                        ? ` and ${list.item_count} in total`
                        : ` 等 ${list.item_count} 篇`
                      : ''}
                  </span>
                ) : null}
                <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <UserRound className="h-3 w-3" />
                    {owner}
                  </span>
                  <span>{en ? `${list.item_count} pieces` : `${list.item_count} 篇`}</span>
                  <span>{shortDate(list.updated_at, en)}</span>
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-[14px] text-muted-foreground group-hover:text-primary sm:pt-1">
                {en ? 'Read through' : '连读'}
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          )
        })}
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3 rounded-lg border border-dashed bg-muted/20 px-4 py-4">
        <BookMarked className="h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium">{en ? 'Keep a list of your own' : '自己攒一条书单'}</p>
          <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">
            {en
              ? 'Save from a work page, arrange it in your library, and make it public if you want it to appear here.'
              : '在作品页收藏，去「我的收藏」整理；愿意公开，就会出现在这一页。'}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/me" search={{ tab: 'library' }}>
            {en ? 'My library' : '我的收藏'}
          </Link>
        </Button>
      </div>

      {totalPages > 1 ? (
        <div className="pt-6">
          <Pagination page={page} totalPages={totalPages} onPageChange={onPageChange} />
        </div>
      ) : null}
    </>
  )
}
