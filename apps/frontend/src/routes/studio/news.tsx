import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowDown, ArrowUp, Eye, EyeOff, PenLine, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/use-auth'
import { requireChiefGuard } from '@/lib/route-guards'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import { blankStory, HEADLINE_MAX, moveStory, newsStore, saveStory, type NewsStory } from '@/sec6/local/news'
import { CoverEditor } from '@/sec6/news/cover-editor'
import { SampleNote } from '@/sec6/shell/sample-note'
import { saveProblem } from '@/sec6/local/store'

export const Route = createFileRoute('/studio/news')({
  // The same door as 站务: the editor-in-chief, deputies and admins. Everyone else gets the 403 page.
  beforeLoad: () => requireChiefGuard(),
  validateSearch: (search: Record<string, unknown>): { edit?: string } => (typeof search.edit === 'string' ? { edit: search.edit } : {}),
  component: NewsDesk,
})

function NewsDesk() {
  const en = useLang() === 'en'
  const { edit } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { user } = useAuth()
  const stories = newsStore.use()
  const by = user?.display_name || user?.username || ''
  const editing = edit === 'new' ? null : stories.find((story) => story.id === edit)
  const close = () => void navigate({ search: {} })

  if (edit && (edit === 'new' || editing)) {
    return <StoryForm key={`${user?.id}:${edit}`} story={editing ?? null} by={by} onClose={close} />
  }
  return (
    <div className="news-desk" data-i18n-skip>
      <div className="desk-head">
        <p>{en ? 'This browser shows the homepage preview in this order.' : '这里的顺序只影响当前浏览器的首页预览。'}</p>
        <Link to="/studio/news" search={{ edit: 'new' }} className="act-solid"><Plus className="h-4 w-4" aria-hidden="true" />{en ? 'New story' : '写一条新闻'}</Link>
      </div>
      {stories.length === 0 && <p className="front-empty">{en ? 'No stories yet.' : '还没有新闻。'}</p>}
      <ol className="desk-list">
        {stories.map((story, index) => (
          <li key={story.id}>
            <img src={story.cover || '/sec6/news-name.webp'} alt="" width={1600} height={900} />
            <div>
              <Link to="/studio/news" search={{ edit: story.id }}><strong>{story.headline}</strong></Link>
              <p>{story.status === 'published' ? (en ? `Public since ${formatDay(story.publishedAt, true)}` : `${formatDay(story.publishedAt, false)}公开`) : en ? 'Draft' : '草稿'} · {story.by}</p>
            </div>
            <div className="desk-actions">
              <button type="button" onClick={() => { if (!moveStory(story.id, -1)) toast.error(saveProblem(newsStore, en)) }} disabled={index === 0} aria-label={en ? `Move up: ${story.headline}` : `上移：${story.headline}`}><ArrowUp className="h-4 w-4" /></button>
              <button type="button" onClick={() => { if (!moveStory(story.id, 1)) toast.error(saveProblem(newsStore, en)) }} disabled={index === stories.length - 1} aria-label={en ? `Move down: ${story.headline}` : `下移：${story.headline}`}><ArrowDown className="h-4 w-4" /></button>
              <Link to="/studio/news" search={{ edit: story.id }} aria-label={en ? `Edit: ${story.headline}` : `编辑：${story.headline}`}><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}</Link>
              <button type="button" onClick={() => {
                const publish = story.status !== 'published'
                if (publish && (!story.headline.trim() || !story.body.trim() || !story.cover)) {
                  toast.info(en ? 'Complete the headline, text and cover before publishing.' : '请先补齐标题、正文和封面。')
                  void navigate({ search: { edit: story.id } })
                  return
                }
                const saved = saveStory({ ...story, status: publish ? 'published' : 'draft', publishedAt: publish ? story.publishedAt ?? new Date().toISOString() : story.publishedAt, updatedAt: new Date().toISOString() })
                if (!saved) { toast.error(saveProblem(newsStore, en)); return }
                toast.success(publish ? (en ? 'Added to this browser’s homepage' : '已在本机首页展示') : en ? 'Saved locally as a draft' : '已从本机首页撤下，变回草稿')
              }}>{story.status === 'published' ? <><EyeOff className="h-4 w-4" aria-hidden="true" />{en ? 'Hide locally' : '本机撤下'}</> : <><Eye className="h-4 w-4" aria-hidden="true" />{en ? 'Show locally' : '本机展示'}</>}</button>
            </div>
          </li>
        ))}
      </ol>
      <SampleNote zh="这里的改动仅在当前浏览器生效。共用此浏览器的人可能看到本机内容。" en="Edits stay in this browser. Other people using it may see the local content." onReset={newsStore.reset} />
    </div>
  )
}

function StoryForm({ story, by, onClose }: { story: NewsStory | null; by: string; onClose: () => void }) {
  const en = useLang() === 'en'
  const [draft, setDraft] = useState<NewsStory>(() => story ?? blankStory(by))
  const [errors, setErrors] = useState<Partial<Record<'headline' | 'body' | 'cover', string>>>({})
  const [busy, setBusy] = useState(false)
  const set = (change: Partial<NewsStory>) => setDraft((now) => ({ ...now, ...change }))

  const save = (status: NewsStory['status']) => {
    const next: typeof errors = {}
    if (!draft.headline.trim()) next.headline = en ? 'A story needs a headline.' : '要有标题。'
    if (status === 'published' && !draft.body.trim()) next.body = en ? 'Write the story before publishing it.' : '公开前要写正文。'
    if (status === 'published' && !draft.cover) next.cover = en ? 'Choose a cover before publishing.' : '公开前要选封面。'
    setErrors(next)
    const wrong = Object.keys(next)[0]
    if (wrong) {
      document.getElementById(`news-${wrong}`)?.focus()
      return
    }
    const now = new Date().toISOString()
    if (!saveStory({ ...draft, headline: draft.headline.trim(), dek: draft.dek.trim(), status, publishedAt: status === 'published' ? draft.publishedAt ?? now : draft.publishedAt, updatedAt: now })) {
      toast.error(saveProblem(newsStore, en))
      return
    }
    toast.success(status === 'published' ? (en ? 'Updated this browser’s homepage' : '已更新本机首页') : en ? 'Draft saved locally' : '草稿已保存在本机')
    onClose()
  }

  return (
    <form className="news-form" data-i18n-skip onSubmit={(event) => { event.preventDefault(); save('published') }} noValidate>
      <h2>{story ? (en ? 'Edit story' : '编辑新闻') : en ? 'New story' : '写一条新闻'}</h2>
      <div className="form-field">
        <label htmlFor="news-headline">{en ? 'Headline' : '标题'}</label>
        <small id="news-headline-hint">{en ? `It sits on the picture, so keep it short. ${draft.headline.length} of ${HEADLINE_MAX}.` : `标题压在图上，要短。${draft.headline.length} / ${HEADLINE_MAX}`}</small>
        <input id="news-headline" type="text" maxLength={HEADLINE_MAX} value={draft.headline} aria-describedby="news-headline-hint" aria-invalid={errors.headline ? true : undefined} onChange={(event) => { set({ headline: event.target.value }); setErrors((all) => ({ ...all, headline: undefined })) }} />
        {errors.headline && <p className="form-error" role="alert">{errors.headline}</p>}
      </div>
      <div className="form-field">
        <label htmlFor="news-dek">{en ? 'One line under it' : '标题下的一句话'}</label>
        <input id="news-dek" type="text" maxLength={90} value={draft.dek} onChange={(event) => set({ dek: event.target.value })} />
      </div>
      <fieldset className="form-field" id="news-cover" tabIndex={-1}>
        <legend>{en ? 'Cover' : '封面'}</legend>
        {errors.cover && <p className="form-error" role="alert">{errors.cover}</p>}
        <CoverEditor cover={draft.cover} headline={draft.headline} dek={draft.dek} onBusy={setBusy}
          onChange={(cover) => { set({ cover }); setErrors((all) => ({ ...all, cover: undefined })) }} />
        <label htmlFor="news-alt">{en ? 'Describe the picture for people who cannot see it' : '给看不到图的人描述一下'}</label>
        <input id="news-alt" type="text" maxLength={160} value={draft.coverAlt} onChange={(event) => set({ coverAlt: event.target.value })} />
      </fieldset>
      <div className="form-field">
        <label htmlFor="news-body">{en ? 'Story' : '正文'}</label>
        <small>{en ? 'Leave a blank line between paragraphs.' : '段落之间空一行。'}</small>
        <textarea id="news-body" rows={9} maxLength={8000} value={draft.body} aria-invalid={errors.body ? true : undefined} onChange={(event) => { set({ body: event.target.value }); setErrors((all) => ({ ...all, body: undefined })) }} />
        {errors.body && <p className="form-error" role="alert">{errors.body}</p>}
      </div>
      <details className="news-english">
        <summary>{en ? 'English version (optional)' : '英文版（选填）'}</summary>
        <p>{en ? 'English readers see the original where this is empty.' : '留空时，英文读者看到的是原文。'}</p>
        <div className="form-field"><label htmlFor="news-headline-en">Headline</label><input id="news-headline-en" type="text" maxLength={90} value={draft.headlineEn ?? ''} onChange={(event) => set({ headlineEn: event.target.value })} /></div>
        <div className="form-field"><label htmlFor="news-dek-en">One line under it</label><input id="news-dek-en" type="text" maxLength={160} value={draft.dekEn ?? ''} onChange={(event) => set({ dekEn: event.target.value })} /></div>
        <div className="form-field"><label htmlFor="news-body-en">Story</label><textarea id="news-body-en" rows={7} maxLength={8000} value={draft.bodyEn ?? ''} onChange={(event) => set({ bodyEn: event.target.value })} /></div>
      </details>
      <SampleNote zh="仅在此浏览器预览，共用此浏览器的人可能看到内容。请使用虚构素材。" en="Local preview only. Use fictional content because others sharing this browser may see it." />
      <p className="form-end">
        <button type="submit" className="act-solid" disabled={busy}>{draft.status === 'published' ? (en ? 'Update local preview' : '更新本机预览') : en ? 'Show on local homepage' : '在本机首页展示'}</button>
        {draft.status !== 'published' && <button type="button" onClick={() => save('draft')} disabled={busy}>{en ? 'Save draft' : '存草稿'}</button>}
        <button type="button" onClick={onClose}>{en ? 'Cancel' : '取消'}</button>
      </p>
    </form>
  )
}
