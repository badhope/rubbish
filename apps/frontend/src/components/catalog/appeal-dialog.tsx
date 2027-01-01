import { useState } from 'react'
import { toast } from 'sonner'
import { useCreateAppeal } from '@/hooks/api/use-modules'
import type { AppealKind } from '@/lib/types'
import { extractError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

const KIND_OPTIONS: { value: AppealKind; label: string; hint: string }[] = [
  {
    value: 'correction',
    label: '更正说明',
    hint: '发现事实或数据需要修正时用。编辑通过后会写进“版本与公开记录”，关注者会收到一条更正通知。',
  },
  {
    value: 'withdraw',
    label: '撤回作品',
    hint: '通过后会立即从公开目录下架；适合本人要求停止公开的情况。',
  },
  {
    value: 'rescore',
    label: '复核作品判断',
    hint: '请站务组复核对作品的判断；不会自动改判，需内容整理核对后给出结论。',
  },
  {
    value: 'rescore_zone',
    label: '复核分区',
    hint: '请站务组复核话题与分区归属；不会自动改动，需内容整理核对后给出结论。',
  },
]

/** 作者对自己已发布作品的申诉入口；撤回/复核同一诉求只能提交一次，更正可多次但只能有一条待处理。 */
export function AppealDialog({
  resourceId,
  open,
  onOpenChange,
}: {
  resourceId: number
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const create = useCreateAppeal(resourceId)
  const [kind, setKind] = useState<AppealKind>('correction')
  const [title, setTitle] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  const selected = KIND_OPTIONS.find((item) => item.value === kind) ?? KIND_OPTIONS[0]
  const correcting = kind === 'correction'
  const minimum = correcting ? 20 : 100
  const valid =
    reason.trim().length >= minimum &&
    reason.trim().length <= 3000 &&
    (!correcting || title.trim().length >= 4)

  const submit = async () => {
    setError('')
    if (!valid) {
      setError(
        correcting
          ? '请写清标题（至少 4 字）和更正说明（至少 20 字）；编辑需要据此核对。'
          : '请把理由写完整，至少 100 字；站务组需要据此核对作品。',
      )
      return
    }
    try {
      await create.mutateAsync({
        kind,
        reason: reason.trim(),
        ...(correcting ? { title: title.trim() } : {}),
      })
      toast.success(correcting ? '更正已提交，编辑通过后会公开记录' : '申诉已提交，站务组会处理；进度可在「我的」查看')
      setReason('')
      setTitle('')
      setKind('correction')
      onOpenChange(false)
    } catch (err) {
      setError(extractError(err, '提交失败，请稍后再试'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setError(''); onOpenChange(next) }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{correcting ? '提交更正' : '作者申诉'}</DialogTitle>
          <DialogDescription>
            {correcting
              ? '更正由编辑核对后公开。说明会写进“版本与公开记录”，关注作者或学科的读者会收到通知。'
              : '申诉会进入站务组队列，处理结果会以站内通知和邮件副本送达。撤回与复核同一诉求只能提交一次。'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>诉求</Label>
            <Select value={kind} onValueChange={(value) => setKind(value as AppealKind)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KIND_OPTIONS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs leading-relaxed text-muted-foreground">{selected.hint}</p>
          </div>

          {correcting ? (
            <div className="space-y-1.5">
              <Label htmlFor="appeal-title">公开记录标题</Label>
              <Input
                id="appeal-title"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：更正图 2 的样本量标注（至少 4 字）"
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="appeal-reason">{correcting ? '更正说明' : '理由与依据'}</Label>
            <Textarea
              id="appeal-reason"
              rows={7}
              maxLength={3000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                correcting
                  ? '写清哪一处有误、改成什么、是否影响结论。至少 20 字。'
                  : '写清发生了什么、你希望站务组核对哪一部分、有哪些可供核对的事实。至少 100 字。'
              }
            />
            <p className={`text-right text-xs ${valid ? 'text-muted-foreground' : 'text-amber-700 dark:text-amber-300'}`}>
              {reason.trim().length}/{minimum} 字起
            </p>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
          <Button disabled={create.isPending || !valid} onClick={() => void submit()}>
            {create.isPending ? '提交中…' : correcting ? '提交更正' : '提交申诉'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
