import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Download, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'

interface ReadingNote {
  id: number
  resource_id: number
  quote: string
  note: string
  created_at: string
  updated_at: string
}

interface PrivateNotesProps {
  resourceId: number
  isAuthenticated: boolean
  loginRedirect: string
  incomingQuote?: string
}

/** M1 私有阅读笔记：仅本人可见，按作品聚合，可编辑/删除/导出 Markdown。 */
export function PrivateNotes({ resourceId, isAuthenticated, loginRedirect, incomingQuote }: PrivateNotesProps) {
  const [notes, setNotes] = useState<ReadingNote[]>([])
  const [quote, setQuote] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingText, setEditingText] = useState('')

  const load = async () => {
    if (!isAuthenticated) {
      setNotes([])
      return
    }
    try {
      const res = await api.get<ReadingNote[]>('/reader/notes', { params: { resource_id: resourceId }, ...({ silent: true } as object) })
      setNotes(res.data)
    } catch {
      setNotes([])
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resourceId, isAuthenticated])

  useEffect(() => {
    if (incomingQuote) setQuote(incomingQuote.slice(0, 1200))
  }, [incomingQuote])

  const saveNote = async () => {
    if (!note.trim()) {
      toast.error('先写一句笔记内容')
      return
    }
    setBusy(true)
    try {
      await api.post('/reader/notes', { resource_id: resourceId, quote: quote.trim(), note: note.trim() })
      setQuote('')
      setNote('')
      toast.success('私人笔记已保存，仅自己可见')
      await load()
    } catch {
      toast.error('保存失败，请稍后再试')
    } finally {
      setBusy(false)
    }
  }

  const saveEdit = async (id: number) => {
    if (!editingText.trim()) return
    setBusy(true)
    try {
      await api.patch(`/reader/notes/${id}`, { note: editingText.trim() })
      setEditingId(null)
      setEditingText('')
      toast.success('笔记已更新')
      await load()
    } catch {
      toast.error('更新失败')
    } finally {
      setBusy(false)
    }
  }

  const removeNote = async (id: number) => {
    setBusy(true)
    try {
      await api.delete(`/reader/notes/${id}`)
      toast.success('笔记已删除')
      await load()
    } catch {
      toast.error('删除失败')
    } finally {
      setBusy(false)
    }
  }

  const exportNotes = async () => {
    try {
      const res = await api.get('/reader/notes/export', {
        params: { resource_id: resourceId },
        responseType: 'text',
        transformResponse: [(data: unknown) => data],
      })
      const text = typeof res.data === 'string' ? res.data : String(res.data ?? '')
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `reading-notes-${resourceId}.md`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('已导出 Markdown')
    } catch {
      toast.error('导出失败')
    }
  }

  return (
    <section id="private-notes" className="mt-8 rounded-xl border border-border bg-card p-4 sm:p-5" aria-label="我的私人笔记">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">我的笔记</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">私人笔记，不公开，仅自己可见</p>
        </div>
        {isAuthenticated && notes.length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => void exportNotes()}>
            <Download className="h-3.5 w-3.5" /> 导出 Markdown
          </Button>
        )}
      </div>

      {!isAuthenticated ? (
        <p className="mt-3 text-sm text-muted-foreground">
          <Link to="/login" search={{ redirect: loginRedirect }} className="text-primary underline underline-offset-2">
            登录
          </Link>
          {' '}后可以保存只属于自己的高亮笔记。
        </p>
      ) : (
        <>
          <div className="mt-3 space-y-2">
            {quote && (
              <blockquote className="rounded-md border-l-2 border-primary/60 bg-muted/40 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
                {quote}
              </blockquote>
            )}
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={4000}
              rows={2}
              placeholder="写一句自己的笔记，例如：这里可以对照第 2.1 节手算"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-primary"
            />
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" disabled={busy} onClick={() => void saveNote()}>保存笔记</Button>
              {quote && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setQuote('')}>清除引文</Button>
              )}
            </div>
          </div>
          <ul className="mt-4 space-y-3">
            {notes.map((item) => (
              <li key={item.id} className="rounded-lg border border-border p-3">
                {item.quote && (
                  <blockquote className="mb-1.5 border-l-2 border-primary/50 pl-2 text-xs text-muted-foreground">
                    {item.quote}
                  </blockquote>
                )}
                {editingId === item.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      rows={2}
                      maxLength={4000}
                      className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                    />
                    <div className="flex gap-2">
                      <Button type="button" size="sm" disabled={busy} onClick={() => void saveEdit(item.id)}>保存</Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setEditingId(null)}>取消</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{item.note}</p>
                    <div className="flex shrink-0 gap-1">
                      <Button type="button" variant="ghost" size="icon" aria-label="编辑笔记" onClick={() => { setEditingId(item.id); setEditingText(item.note) }}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label="删除笔记" disabled={busy} onClick={() => void removeNote(item.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
