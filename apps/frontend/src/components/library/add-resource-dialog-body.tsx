import { useState } from 'react'
import { Search } from 'lucide-react'
import { validationError } from '@/lib/notify'
import { useResources } from '@/hooks/api/use-modules'
import { LoadingSkeleton } from '@/components/common/state'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

interface AddResourceDialogBodyProps {
  existingIds: Set<number>
  addPending: boolean
  onAdd: (resourceId: number) => Promise<void>
  onDone: () => void
}

export function AddResourceDialogBody({
  existingIds,
  addPending,
  onAdd,
  onDone,
}: AddResourceDialogBodyProps) {
  const [q, setQ] = useState('')
  const [committedQ, setCommittedQ] = useState('')
  const [manualId, setManualId] = useState('')
  const { data, isLoading, isError } = useResources({
    q: committedQ || undefined,
    page_size: 10,
  })

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setCommittedQ(q.trim())
  }

  const onAddManual = async (e: React.FormEvent) => {
    e.preventDefault()
    const resourceId = Number(manualId)
    if (!resourceId || Number.isNaN(resourceId)) {
      validationError('请输入有效的作品编号')
      return
    }
    await onAdd(resourceId)
    setManualId('')
  }

  const onPick = async (resourceId: number) => {
    await onAdd(resourceId)
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSearch} className="flex gap-2">
        <Input
          placeholder="标题/作者/开头"
          aria-label="在合集内搜索作品"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button type="submit" variant="outline" size="sm">
          <Search className="h-4 w-4" />
          搜索
        </Button>
      </form>

      {committedQ && (
        <div className="max-h-64 space-y-2 overflow-y-auto rounded-md border p-2">
          {isLoading ? (
            <LoadingSkeleton rows={3} />
          ) : isError ? (
            <p className="text-sm text-destructive">搜索失败</p>
          ) : !data || data.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">无匹配结果</p>
          ) : (
            data.data.map((r) => {
              const added = existingIds.has(r.id)
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 hover:bg-accent"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.authors.join(', ')} · {r.year}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={added ? 'secondary' : 'outline'}
                    disabled={added || addPending}
                    onClick={() => onPick(r.id)}
                  >
                    {added ? '已添加' : '添加'}
                  </Button>
                </div>
              )
            })
          )}
        </div>
      )}

      <div className="border-t pt-4">
        <p className="mb-2 text-xs text-muted-foreground">或直接输入作品编号</p>
        <form onSubmit={onAddManual} className="flex gap-2">
          <Input
            type="number"
            placeholder="作品编号"
            aria-label="输入作品编号添加到合集"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={addPending}>
            添加
          </Button>
        </form>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          完成
        </Button>
      </DialogFooter>
    </div>
  )
}