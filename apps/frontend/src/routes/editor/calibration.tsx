import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { denied, redirectToLogin } from '@/lib/route-guards'
import { ArrowLeft, BarChart3, Layers, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { getAuthState } from '@/lib/auth'
import {
  useCalibrationSamples,
  useCreateCalibrationSamples,
  useReviewerCalibration,
} from '@/hooks/api/use-modules'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/common/state'
import { extractError } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export const Route = createFileRoute('/editor/calibration')({
  beforeLoad: () => {
    const state = getAuthState()
    if (!state.isAuthenticated) redirectToLogin()
    const roles = state.user?.roles ?? []
    if (!state.isAdmin && !roles.some((r) => ['editor', 'section_editor', 'editor_in_chief'].includes(r))) {
      denied()
    }
  },
  component: CalibrationPage,
})

const FLAG_LABELS: Record<string, string> = {
  harsh: '偏严',
  lenient: '偏宽',
  high_variance: '波动大',
  insufficient_volume: '样本不足',
}

/** 接口字段缺失或不是合法日期时不要渲染 Invalid Date；整段日期隐藏即可。 */
function formatDateRange(start?: string, end?: string) {
  if (!start || !end) return null
  const startDate = new Date(start)
  const endDate = new Date(end)
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return null
  return `${startDate.toLocaleDateString('zh-CN')} – ${endDate.toLocaleDateString('zh-CN')}`
}

function CalibrationPage() {
  const now = new Date()
  const currentYear = now.getFullYear()
  const currentQuarter = Math.floor(now.getMonth() / 3) + 1
  const [year, setYear] = useState(currentYear)
  const [quarter, setQuarter] = useState(currentQuarter)
  const { data, isLoading, isError, refetch } = useReviewerCalibration(year, quarter)
  const samplesQuery = useCalibrationSamples(year, quarter)
  const createSamples = useCreateCalibrationSamples()

  const rows = data?.reviewers ?? []
  const samples = samplesQuery.data?.samples ?? []
  const years = Array.from({ length: 5 }, (_, i) => currentYear - i)
  const period = data ? formatDateRange(data.period_start, data.period_end) : null

  return (
    <div>
      <PageHeader
        title="互评成员季度校准"
        description="看每位互评成员相对同稿共识的平均偏移与推荐分布；只用于定向沟通，不自动降级或封禁。"
        actions={
          <Link to="/studio/editorial" search={{ stage: 'pipeline' }}>
            <Button variant="outline" size="sm">
              <ArrowLeft className="mr-1 h-4 w-4" aria-hidden />
              返回工作台
            </Button>
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="calibration-year">年份</Label>
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger id="calibration-year" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((item) => (
                <SelectItem key={item} value={String(item)}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="calibration-quarter">季度</Label>
          <Select value={String(quarter)} onValueChange={(v) => setQuarter(Number(v))}>
            <SelectTrigger id="calibration-quarter" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[1, 2, 3, 4].map((item) => (
                <SelectItem key={item} value={String(item)}>
                  第 {item} 季度
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {data ? (
          <div className="text-xs text-muted-foreground">
            {period ? `${period} · ` : ''}纳入 {data.submission_count ?? 0} 篇已有互评的作品
          </div>
        ) : null}
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : isError ? (
        <ErrorState message="校准数据加载失败，可重试。" onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="本季度还没有完成的互评意见"
          description="互评成员提交意见后，这里会按同稿共识计算偏移；样本不足时不会给出偏严/偏宽结论。"
        />
      ) : (
        <>
          <div className="mb-3 rounded-md border border-dashed bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
            <span className="mr-1 font-medium text-foreground">读法：</span>
            偏移 = 本人总分 − 同稿其他互评成员均分。偏严/偏宽阈值 ±8 分，波动大为平均绝对偏移 ≥15 分；
            少于 2 份互评只标“样本不足”，不据此评价互评成员。
          </div>
          <p className="mb-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground lg:hidden">
            <span aria-hidden>⇠</span> 左右滑动查看全部列 <span aria-hidden>⇢</span>
          </p>
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">互评成员</th>
                    <th className="px-4 py-3 font-medium">完成互评</th>
                    <th className="px-4 py-3 font-medium">平均总分</th>
                    <th className="px-4 py-3 font-medium">平均偏移</th>
                    <th className="px-4 py-3 font-medium">平均绝对偏移</th>
                    <th className="px-4 py-3 font-medium">推荐倾向</th>
                    <th className="px-4 py-3 font-medium">标记</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.reviewer_id} className="border-b last:border-0">
                      <td className="px-4 py-3 font-medium">{row.username}</td>
                      <td className="px-4 py-3 tabular-nums">{row.completed_reviews}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {row.avg_score === null ? '—' : row.avg_score.toFixed(1)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {row.avg_deviation === null
                          ? '—'
                          : `${row.avg_deviation > 0 ? '+' : ''}${row.avg_deviation.toFixed(1)}`}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {row.avg_abs_deviation === null
                          ? '—'
                          : row.avg_abs_deviation.toFixed(1)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {row.accept_rate === null ? '—' : `${row.accept_rate.toFixed(1)}%`}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {row.flags.length === 0 ? (
                            <Badge variant="outline">稳定</Badge>
                          ) : (
                            row.flags.map((flag) => (
                              <Badge
                                key={flag}
                                variant={flag === 'insufficient_volume' ? 'outline' : 'secondary'}
                              >
                                {FLAG_LABELS[flag] ?? flag}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
          <p className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
            <BarChart3 className="h-3.5 w-3.5" aria-hidden />
            推荐倾向 = 通过 1.0 / 小改 0.75 / 大改 0.25 / 不通过 0.0 的加权均值，不等同于内容整理通过率。
          </p>
        </>
      )}

      <div className="mt-8 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Layers className="h-4 w-4" aria-hidden /> 季度匿名对照样本
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              每季度从至少两位互评成员完成评分的作品中抽最多 5 篇，保存匿名分数快照；
              只显示 A/B/C 标签，不含互评成员姓名和 ID，用于校准会对照同稿分歧。
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={createSamples.isPending || samplesQuery.isLoading}
            onClick={() =>
              createSamples.mutate(
                { year, quarter },
                {
                  onSuccess: () => toast.success('本季度匿名对照样本已就绪'),
                  onError: (err) => toast.error(extractError(err, '抽取失败')),
                },
              )
            }
          >
            <RefreshCw className={`mr-1 h-4 w-4 ${createSamples.isPending ? 'animate-spin' : ''}`} aria-hidden />
            {samples.length ? '检查/保留本季度样本' : '抽取 5 篇对照样本'}
          </Button>
        </div>

        {samplesQuery.isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : samples.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            本季度还没有对照样本。等有至少 2 份同稿互评后，点击右上角抽取；样本一旦生成会在本季度内保持稳定。
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {samples.map((sample, index) => (
              <Card key={sample.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground">样本 {index + 1} · #{sample.submission_id}</div>
                      <h3 className="mt-1 line-clamp-2 font-medium">{sample.title}</h3>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Badge variant="outline">{sample.discipline || '未分类'}</Badge>
                        <Badge variant="secondary">{sample.review_count} 份评分</Badge>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-xs text-muted-foreground">共识</div>
                      <div className="text-lg font-semibold tabular-nums">
                        {sample.consensus_score === null ? '—' : sample.consensus_score.toFixed(1)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        极差 {sample.score_spread === null ? '—' : sample.score_spread.toFixed(1)}
                      </div>
                    </div>
                  </div>
                  <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                    {sample.abstract}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {sample.reviewer_scores.map((score) => (
                      <Badge key={score.label} variant="outline" className="gap-1">
                        {score.label} · {score.score.toFixed(1)} · {score.recommendation || '—'}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
