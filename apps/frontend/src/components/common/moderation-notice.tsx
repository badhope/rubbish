import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ShieldAlert } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/use-auth'
import { extractError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type Warning = { id: number; reason: string; duration_days: number; expires_at?: string | null; created_at: string }

/** 未确认的站内警告：登录后主动弹出，确认前后端会阻止发布动作。 */
export function ModerationNotice() {
  const { isAuthenticated } = useAuth()
  const qc = useQueryClient()
  const { data } = useQuery<{ items: Warning[] }>({
    queryKey: ['sanctions', 'me', 'active'],
    queryFn: async () => (await api.get('/sanctions/me/active')).data,
    enabled: isAuthenticated,
    staleTime: 60_000,
    retry: false,
  })
  const items = data?.items ?? []
  if (!isAuthenticated || items.length === 0) return null
  const acknowledge = async () => {
    try {
      await Promise.all(items.map((item) => api.post(`/sanctions/${item.id}/ack`)))
      toast.success('已确认，可以继续发布')
      await qc.invalidateQueries({ queryKey: ['sanctions', 'me', 'active'] })
    } catch (e) {
      toast.error(extractError(e, '确认失败，请稍后再试'))
    }
  }
  return (
    <Dialog open>
      <DialogContent showCloseButton={false} className="sm:max-w-md" onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-amber-600" />收到一条站内警告</DialogTitle>
          <DialogDescription>请先阅读原因并确认；确认后不影响正常写作、回复和私信。</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border border-amber-300/70 bg-amber-50/70 p-3 text-sm text-amber-950">
              <p className="whitespace-pre-wrap">{item.reason}</p>
              <p className="mt-1 text-xs opacity-75">{item.expires_at ? `有效期至 ${new Date(item.expires_at).toLocaleString()}` : '长期有效，可申诉'}</p>
            </li>
          ))}
        </ul>
        <Button className="w-full" onClick={() => void acknowledge()}>我已知晓</Button>
      </DialogContent>
    </Dialog>
  )
}
