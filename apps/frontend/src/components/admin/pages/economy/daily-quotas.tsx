import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'

const LABELS: Record<string, string> = {
  question: '提问',
  answer: '回答',
  thought: '短动态',
  topic: '帖子',
  comment: '评论',
}

/**
 * 每日限额的读写端点只给平台管理员（require_admin）。经验后台也对主编和经验管理员开放：
 * 1.81.13 里他们一进页面就收到 403 和一条未处理的 Promise 拒绝。现在只有管理员看到这张卡。
 */
export function DailyQuotasCard() {
  const { isAdmin } = useAuth()
  if (!isAdmin) return null
  return <DailyQuotasForm />
}

function DailyQuotasForm() {
  const [base, setBase] = useState<Record<string, number>>({})
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const load = useCallback(() => {
    setLoadError(false)
    api.get('/admin/daily-quotas').then(
      (res) => setBase(res.data.base ?? {}),
      () => setLoadError(true),
    )
  }, [])
  useEffect(() => {
    load()
  }, [load])
  const save = async () => {
    setSaving(true)
    try {
      await api.put('/admin/daily-quotas', base)
      toast.success('每日限额已保存')
    } catch {
      toast.error('保存失败，请稍后再试')
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">每日限额（新人基础值）</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          每升 1 级各项 +20%，封顶为新人 5 倍。这里改的是 Level 1 的基础额度，保存后实时生效。
        </p>
        {loadError ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
            <span>每日限额加载失败，当前不能修改。</span>
            <Button size="sm" variant="outline" onClick={load}>
              重试
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {Object.keys(LABELS).map((key) => (
                <label key={key} className="space-y-1 text-xs">
                  <span className="text-muted-foreground">{LABELS[key]}</span>
                  <Input
                    type="number"
                    min={1}
                    max={1000}
                    value={base[key] ?? ''}
                    onChange={(e) => setBase((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                  />
                </label>
              ))}
            </div>
            <Button size="sm" onClick={save} disabled={saving || !base.question}>
              {saving ? '保存中…' : '保存限额'}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
