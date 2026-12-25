import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, FileText, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { extractError, formatDateTime } from '@/lib/utils'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, Loading } from '@/components/common/state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

interface PreviewRow {
  id: number
  title: string
  docx_ready: boolean
  pdf_ready: boolean
  stale: boolean
  error: string | null
  built_at: string | null
}

interface PreviewAudit {
  counts: {
    total: number
    docx_ready: number
    pdf_ready: number
    both_ready: number
    missing_docx: number
    missing_pdf: number
    errors: number
    stale: number
    checked_stale: boolean
  }
  rows: PreviewRow[]
}

interface RebuildResult {
  requested: number
  results: Array<{
    id: number
    ok: boolean
    cached?: boolean
    docx_bytes?: number
    pdf_bytes?: number
    error?: string | null
  }>
}

export default function PreviewAssetsAdminPage() {
  const qc = useQueryClient()
  const [deep, setDeep] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)

  const auditQ = useQuery<PreviewAudit>({
    queryKey: ['admin', 'preview-assets', deep],
    queryFn: async () =>
      (
        await api.get<PreviewAudit>('/catalog/admin/preview-assets', {
          params: { check_stale: deep },
          timeout: 120_000,
        })
      ).data,
  })

  const rebuildMut = useMutation({
    mutationFn: async (ids: number[]) =>
      (
        await api.post<RebuildResult>(
          '/catalog/admin/preview-assets/rebuild',
          { ids, force: false },
          { timeout: 180_000 },
        )
      ).data,
  })

  const counts = auditQ.data?.counts
  const problems = auditQ.data?.rows ?? []
  const missing = (counts?.missing_docx ?? 0) + (counts?.missing_pdf ?? 0)
  const healthy = counts?.both_ready ?? 0

  const cards = useMemo(
    () =>
      counts
        ? [
            { label: '文章总数', value: counts.total, hint: '当前租户全部作品' },
            { label: 'Word 可用', value: counts.docx_ready, hint: '持久 DOCX 已落存储' },
            { label: 'PDF 可用', value: counts.pdf_ready, hint: '持久 PDF 已落存储' },
            { label: 'Word/PDF 齐全', value: healthy, hint: '两条通道都能直接打开' },
            { label: '待补', value: missing, hint: '缺失的 Word 或 PDF 份数' },
            { label: '错误', value: counts.errors, hint: '最近一次生成失败' },
            {
              label: '内容过期',
              value: counts.stale,
              hint: deep ? '正文或题录已改' : '开启深度检查后统计',
            },
          ]
        : [],
    [counts, deep, healthy, missing],
  )

  const handleRebuild = async (ids: number[]) => {
    if (ids.length === 0) return
    const chunk = ids.slice(0, 20)
    setProgress(`正在重建 ${chunk.length} 篇…`)
    try {
      const data = await rebuildMut.mutateAsync(chunk)
      const failed = data.results.filter((item) => !item.ok)
      const generated = data.results.filter((item) => item.ok && !item.cached).length
      if (failed.length === 0) {
        toast.success(`已生成 ${generated} 篇；缓存命中 ${data.results.length - generated} 篇`)
      } else {
        toast.error(`${failed.length} 篇失败，其余已生成；失败原因已写进巡检`)
      }
      void qc.invalidateQueries({ queryKey: ['admin', 'preview-assets'] })
    } catch (err) {
      toast.error(extractError(err, '补齐失败；请检查存储与 LibreOffice'))
    } finally {
      setProgress(null)
    }
  }

  return (
    <div>
      <PageHeader
        title="文档预览资产"
        description="每篇刊出文章在存储里至少留一份规范化 Word 和一份 PDF。发布时自动生成；这里只处理存量缺失、生成失败和正文改过但未重建的情况。"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void auditQ.refetch()}
              disabled={auditQ.isFetching}
            >
              {auditQ.isFetching ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-1.5 h-4 w-4" />
              )}
              重新检查
            </Button>
            <Button
              variant={deep ? 'default' : 'outline'}
              size="sm"
              onClick={() => setDeep((value) => !value)}
            >
              {deep ? '已开启深度检查' : '深度检查内容过期'}
            </Button>
            <Button
              size="sm"
              disabled={problems.length === 0 || rebuildMut.isPending}
              onClick={() => void handleRebuild(problems.map((row) => row.id))}
            >
              {rebuildMut.isPending ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <FileText className="mr-1.5 h-4 w-4" />
              )}
              补齐缺失（本轮最多 20 篇）
            </Button>
          </div>
        }
      />

      {progress ? (
        <p className="mb-3 rounded-lg border border-primary/20 bg-primary/[0.04] px-3 py-2 text-xs text-primary">
          {progress}
        </p>
      ) : null}

      {auditQ.isLoading ? (
        <Loading />
      ) : auditQ.isError ? (
        <ErrorState
          message={extractError(auditQ.error, '巡检失败：无法读取预览资产状态')}
          onRetry={() => void auditQ.refetch()}
        />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {cards.map((card) => (
              <Card key={card.label} className="shadow-none">
                <CardContent className="p-3">
                  <p className="text-[11px] text-muted-foreground">
                    {card.label}
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {card.value.toLocaleString('zh-CN')}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    {card.hint}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardContent className="p-0">
              {problems.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                  <p className="text-sm font-medium">当前没有问题项</p>
                  <p className="text-xs text-muted-foreground">
                    {deep
                      ? 'Word、PDF 与正文指纹都一致。'
                      : '每个作品都有可用的 Word 和 PDF；要核对内容是否随正文更新，可开深度检查。'}
                  </p>
                </div>
              ) : (
                <div className="divide-y">
                  <div className="hidden grid-cols-[1fr_88px_88px_88px_auto] items-center gap-3 px-4 py-2.5 text-[11px] text-muted-foreground sm:grid">
                    <span>文章</span>
                    <span>Word</span>
                    <span>PDF</span>
                    <span>状态</span>
                    <span className="text-right">操作</span>
                  </div>
                  {problems.map((row) => (
                    <div
                      key={row.id}
                      className="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_88px_88px_88px_auto] sm:items-center sm:gap-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{row.title}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          #{row.id}
                          {row.built_at ? ` · 生成于 ${formatDateTime(row.built_at)}` : ' · 尚未生成'}
                        </p>
                        {row.error ? (
                          <p className="mt-1 line-clamp-2 text-[11px] text-destructive">
                            {row.error}
                          </p>
                        ) : null}
                      </div>
                      <Badge
                        variant={row.docx_ready ? 'secondary' : 'destructive'}
                        className="w-fit"
                      >
                        {row.docx_ready ? '可用' : '缺失'}
                      </Badge>
                      <Badge
                        variant={row.pdf_ready ? 'secondary' : 'destructive'}
                        className="w-fit"
                      >
                        {row.pdf_ready ? '可用' : '缺失'}
                      </Badge>
                      <div className="flex flex-wrap gap-1">
                        {row.stale ? (
                          <Badge variant="outline" className="gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            过期
                          </Badge>
                        ) : (
                          <Badge variant="outline">未过期</Badge>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="justify-self-start sm:justify-self-end"
                        disabled={rebuildMut.isPending}
                        onClick={() => void handleRebuild([row.id])}
                      >
                        重建
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          {problems.length >= 100 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              问题项最多展示 100 条；顶部计数是全量。先补齐这一批，再点“重新检查”继续。
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
