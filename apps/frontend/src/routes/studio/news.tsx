import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowDown, ArrowUp, Eye, EyeOff, PenLine, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAuthStore } from '@/lib/auth'
import { requireAdminGuard } from '@/lib/route-guards'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import { readLegacyNews } from '@/sec6/local/news'
import { editorProblem, httpStatus, incomplete, PAGE_SIZE, useDesk, useNewsWrite, useStory } from '@/sec6/news/api'
import { CoverEditor } from '@/sec6/news/cover-editor'
import { NewsImage } from '@/sec6/news/news-image'
import { InlineLoading, LoadingSkeleton } from '@/components/common/state'
import { emptyStory, HEADLINE_MAX, NEWS_LINKS, newsLink, validSlug, type NewsFields, type NewsStory, type NewsSummary } from '@/sec6/news/story'

export const Route = createFileRoute('/studio/news')({
  beforeLoad: () => requireAdminGuard(),
  validateSearch: (search: Record<string, unknown>): { edit?: string } => (typeof search.edit === 'string' ? { edit: search.edit } : {}),
  component: NewsDesk,
})

function NewsDesk() {
  const { edit } = Route.useSearch()
  const navigate = Route.useNavigate()
  const version = useAuthStore((s) => s.sessionVersion)
  const isAdmin = useAuthStore((s) => Boolean(s.token && s.user?.is_admin))
  if (!isAdmin) return null
  const close = () => void navigate({ search: {} })
  if (edit === 'new') return <StoryForm key={version} onClose={close} />
  if (edit) return <ExistingStory key={`${version}:${edit}`} id={edit} onClose={close} />
  return <DeskList key={version} />
}

function ExistingStory({ id, onClose }: { id: string; onClose: () => void }) {
  const en = useLang() === 'en'
  const query = useStory(id, true)
  if (query.data && httpStatus(query.error) !== 403) return <StoryForm story={query.data} onClose={onClose} />
  const missing = !validSlug(id) || httpStatus(query.error) === 404
  if (query.isPending && !missing) {
    return <InlineLoading label={en ? 'Opening story…' : '正在打开新闻…'} className="py-4" />
  }
  return <div className="latest-note" data-i18n-skip>
    <p role="alert">{missing ? (en ? 'Story not found.' : '未找到这条新闻。') : en ? 'Could not open the story.' : '暂时无法打开新闻。'}</p>
    {!missing && <button type="button" onClick={() => void query.refetch()}>{en ? 'Try again' : '重试'}</button>}
    <button type="button" onClick={onClose}>{en ? 'Back to news' : '返回新闻列表'}</button>
  </div>
}

function DeskList() {
  const en = useLang() === 'en'
  const navigate = Route.useNavigate()
  const [page, setPage] = useState(0)
  const [legacy] = useState(readLegacyNews)
  const [importing, setImporting] = useState<NewsFields>()
  const [confirm, setConfirm] = useState<NewsSummary>()
  const list = useDesk(page)
  const write = useNewsWrite()
  const stories = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const busy = write.isPending || list.isFetching
  if (importing) return <StoryForm imported={importing} onClose={() => { setImporting(undefined); setPage(0) }} />

  const changeVisibility = (story: NewsSummary) => {
    const publish = story.status === 'draft'
    setConfirm(undefined)
    write.mutate({ action: 'status', story, status: publish ? 'published' : 'draft' }, {
      onSuccess: () => toast.success(publish ? (en ? 'Published' : '新闻已发布') : en ? 'Returned to drafts' : '已撤下，新闻保留为草稿'),
      onError: (error) => {
        if (incomplete(error)) {
          toast.info(en ? 'Add text and a cover before publishing.' : '请先补齐正文和封面。')
          void navigate({ search: { edit: story.id } })
        }
      },
    })
  }

  const move = (story: NewsSummary, direction: -1 | 1, index: number) => {
    setConfirm(undefined)
    write.mutate({ action: 'move', story, direction }, {
      onSuccess: () => setPage(Math.floor((index + direction) / PAGE_SIZE)),
    })
  }

  return (
    <div className="news-desk" data-i18n-skip>
      <div className="desk-head">
        <p>{en ? 'The first 16 published stories appear on the homepage in this order.' : '首页按这里的顺序展示前 16 条已发布新闻。'}</p>
        <Link to="/studio/news" search={{ edit: 'new' }} className="act-solid"><Plus className="h-4 w-4" aria-hidden="true" />{en ? 'New story' : '写一条新闻'}</Link>
      </div>
      {/* Keep the local draft control still while the server list arrives. */}
      {legacy === null && <p className="latest-note">{en ? 'Local previews could not be read. Nothing was changed.' : '无法读取旧版本机预览，原数据已保留。'}</p>}
      {legacy && legacy.length > 0 && <details className="news-english legacy-news">
        <summary>{en ? 'Previous previews on this device' : '这台设备上的旧版预览'} ({legacy.length})</summary>
        <p>{en ? 'This browser may be shared. Review your own work before saving a copy as a draft shared with site administrators.' : '这台设备可能由多人共用。请先确认是自己的稿件，再保存为管理员共享草稿。'}</p>
        {legacy.map((draft, i) => <div className="desk-head" key={i}><span>{draft.headline}</span><div className="desk-actions">
          <button type="button" onClick={() => setImporting(draft)}>{en ? 'Review local copy' : '核对本机内容'}</button>
        </div></div>)}
      </details>}
      {list.isPending && <LoadingSkeleton rows={4} className="py-4" />}
      {list.isError && <div className="latest-note">
        <p role="alert">{en ? 'Could not load the news desk.' : '新闻列表暂时无法加载。'}</p>
        <button type="button" onClick={() => void list.refetch()}>{en ? 'Try again' : '重试'}</button>
      </div>}
      {write.isError && !incomplete(write.error) && <p className="form-error" role="alert">{editorProblem(write.error, en)}</p>}
      {list.isSuccess && total === 0 && <p className="front-empty">{en ? 'No stories yet.' : '还没有新闻。'}</p>}
      {list.isSuccess && <ol className="desk-list" aria-busy={busy}>
        {stories.map((story, index) => {
          const position = page * PAGE_SIZE + index
          const published = story.status === 'published'
          const confirming = confirm?.id === story.id && confirm.revision === story.revision
          return (
            <li key={story.id}>
              <NewsImage src={story.cover || '/sec6/news-name.webp'} alt="" width={1600} height={900} />
              <div>
                <Link to="/studio/news" search={{ edit: story.id }}><strong>{story.headline}</strong></Link>
                <p>{published ? (en ? `Published ${formatDay(story.publishedAt, true)}` : `${formatDay(story.publishedAt, false)} 发布`) : en ? 'Draft' : '草稿'} · {story.isSample ? (en ? 'Example' : '示例') : story.by}</p>
                {published && <Link className="desk-read" to="/news/$newsId" params={{ newsId: story.id }}>{en ? 'Open story' : '查看新闻'}</Link>}
              </div>
              <div className="desk-actions">
                {confirming ? <>
                  <button type="button" disabled={busy} onClick={() => changeVisibility(story)}>{published ? (en ? 'Confirm withdrawal' : '确认撤下') : en ? 'Confirm publication' : '确认发布'}</button>
                  <button type="button" onClick={() => setConfirm(undefined)}>{en ? 'Cancel' : '取消'}</button>
                </> : <>
                  <button type="button" onClick={() => move(story, -1, position)} disabled={busy || position === 0} aria-label={en ? `Move up: ${story.headline}` : `上移：${story.headline}`}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" onClick={() => move(story, 1, position)} disabled={busy || position === total - 1} aria-label={en ? `Move down: ${story.headline}` : `下移：${story.headline}`}><ArrowDown className="h-4 w-4" /></button>
                  <Link to="/studio/news" search={{ edit: story.id }} aria-label={en ? `Edit: ${story.headline}` : `编辑：${story.headline}`}><PenLine className="h-4 w-4" aria-hidden="true" />{en ? 'Edit' : '编辑'}</Link>
                  <button type="button" disabled={busy} onClick={() => setConfirm(story)}>{published ? <><EyeOff className="h-4 w-4" aria-hidden="true" />{en ? 'Withdraw' : '撤下'}</> : <><Eye className="h-4 w-4" aria-hidden="true" />{en ? 'Publish' : '发布'}</>}</button>
                </>}
              </div>
            </li>
          )
        })}
      </ol>}
      {total > PAGE_SIZE && <div className="form-end">
        <button type="button" disabled={busy || page === 0} onClick={() => setPage(page - 1)}>{en ? 'Previous' : '上一页'}</button>
        <span>{page + 1} / {Math.ceil(total / PAGE_SIZE)}</span>
        <button type="button" disabled={busy || (page + 1) * PAGE_SIZE >= total} onClick={() => setPage(page + 1)}>{en ? 'Next' : '下一页'}</button>
      </div>}
    </div>
  )
}

function StoryForm({ story, imported, onClose }: { story?: NewsStory; imported?: NewsFields; onClose: () => void }) {
  const en = useLang() === 'en'
  // A focus refetch must not silently advance the revision of a form already being edited.
  const [original] = useState(story)
  const [draft, setDraft] = useState<NewsFields>(() => original ?? imported ?? emptyStory())
  const [errors, setErrors] = useState<Partial<Record<'headline' | 'body' | 'cover' | 'sourceUrl', string>>>({})
  const [cropping, setBusy] = useState(false)
  const write = useNewsWrite()
  const busy = cropping || write.isPending
  const conflict = httpStatus(write.error) === 409 || original?.revision !== story?.revision
  const set = (change: Partial<NewsFields>) => setDraft((now) => ({ ...now, ...change }))

  const save = (status: NewsSummary['status'], asCopy = false) => {
    if (busy || (conflict && !asCopy) || (imported && status !== 'draft')) return
    const next: typeof errors = {}
    if (!draft.headline.trim()) next.headline = en ? 'A story needs a headline.' : '要有标题。'
    if (status === 'published' && !draft.body.trim()) next.body = en ? 'Write the story before publishing it.' : '公开前要写正文。'
    if (status === 'published' && !draft.cover) next.cover = en ? 'Choose a cover before publishing.' : '公开前要选封面。'
    if (draft.sourceUrl?.trim() && !/^https?:\/\//i.test(draft.sourceUrl.trim())) next.sourceUrl = en ? 'Use a full http:// or https:// link.' : '来源链接需以 http:// 或 https:// 开头。'
    setErrors(next)
    const wrong = Object.keys(next)[0]
    if (wrong) {
      document.getElementById(`news-${wrong}`)?.focus()
      return
    }
    const copy = asCopy && draft.cover.startsWith('/api/') ? { ...draft, cover: '' } : draft
    write.mutate({ action: 'save', original: asCopy ? undefined : original, draft: copy, status }, {
      onSuccess: () => {
        toast.success(status === 'published' ? (en ? 'Published' : '新闻已发布') : en ? 'Draft saved' : '草稿已保存')
        onClose()
      },
    })
  }

  return (
    <form className="news-form" data-i18n-skip onSubmit={(event) => event.preventDefault()} noValidate>
      <h2>{imported ? (en ? 'Review local copy' : '核对本机内容') : original ? (en ? 'Edit story' : '编辑新闻') : en ? 'New story' : '写一条新闻'}</h2>
      {imported && <p className="latest-note">{en ? 'Import makes a draft visible to site administrators. Your local copy stays here.' : '导入后其他网站管理员可以看到这份草稿。本机原稿会保留。'}</p>}
      {original?.isSample && <p className="latest-note">{en ? 'This is an example. Saving replaces it with your own story.' : '这是示例新闻，保存会将它替换为你的稿件。'}</p>}
      <fieldset disabled={write.isPending} className="news-fields">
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
        <div className="form-field">
          <label htmlFor="news-source-url">{en ? 'Source link (optional)' : '来源链接（选填）'}</label>
          <small>{en ? 'Link to the original report or document. Only http and https links are shown.' : '原始报道或文件的链接，仅支持 http/https；没有来源可不填。'}</small>
          <input id="news-source-url" type="url" maxLength={500} value={draft.sourceUrl ?? ''} placeholder="https://…" aria-invalid={errors.sourceUrl ? true : undefined} onChange={(event) => { set({ sourceUrl: event.target.value }); setErrors((all) => ({ ...all, sourceUrl: undefined })) }} />
          {errors.sourceUrl && <p className="form-error" role="alert">{errors.sourceUrl}</p>}
        </div>
        <div className="form-field">
          <label htmlFor="news-source-label">{en ? 'Source name (optional)' : '来源名称（选填）'}</label>
          <input id="news-source-label" type="text" maxLength={120} value={draft.sourceLabel ?? ''} placeholder={en ? 'Publication or site name' : '媒体、期刊或网站名称'} onChange={(event) => set({ sourceLabel: event.target.value })} />
        </div>
        <div className="form-field">
          <label htmlFor="news-destination">{en ? 'Related page (optional)' : '相关阅读入口（选填）'}</label>
          <small>{en ? 'Add one link at the end of the story. Existing sign-in rules still apply.' : '在新闻末尾显示一个站内入口，沿用目标页面原有的登录要求。'}</small>
          <select id="news-destination" value={draft.destination ?? ''} onChange={event => set({ destination: newsLink(event.target.value)?.[0] ?? null })}>
            <option value="">{en ? 'No link' : '不添加入口'}</option>
            {NEWS_LINKS.map(([key, , zh, english]) => <option key={key} value={key}>{en ? english : zh}</option>)}
          </select>
        </div>
        <details className="news-english">
          <summary>{en ? 'English version (optional)' : '英文版（选填）'}</summary>
          <p>{en ? 'English readers see the original where this is empty.' : '留空时，英文读者看到的是原文。'}</p>
          <div className="form-field"><label htmlFor="news-headline-en">Headline</label><input id="news-headline-en" type="text" maxLength={90} value={draft.headlineEn ?? ''} onChange={(event) => set({ headlineEn: event.target.value })} /></div>
          <div className="form-field"><label htmlFor="news-dek-en">One line under it</label><input id="news-dek-en" type="text" maxLength={160} value={draft.dekEn ?? ''} onChange={(event) => set({ dekEn: event.target.value })} /></div>
          <div className="form-field"><label htmlFor="news-body-en">Story</label><textarea id="news-body-en" rows={7} maxLength={8000} value={draft.bodyEn ?? ''} onChange={(event) => set({ bodyEn: event.target.value })} /></div>
        </details>
      </fieldset>
      {conflict && <div role="alert" className="form-error">
        {en ? 'This story has changed. Your edits are still here. Save a separate draft or reopen the latest version.' : '其他管理员已更新这条新闻。你的输入已保留，可以另存草稿，或返回列表打开最新版本。'}
        {draft.cover.startsWith('/api/') && (en ? ' Reselect the cover for a separate copy.' : '另存的草稿需重新选择封面。')}
      </div>}
      {write.isError && httpStatus(write.error) !== 409 && <p className="form-error" role="alert">{editorProblem(write.error, en)}</p>}
      <div className="form-end">
        {conflict ? <button type="button" className="act-solid" onClick={() => save('draft', true)} disabled={busy}>{en ? 'Save a separate draft' : '另存为草稿'}</button> : <>
          {!imported && <button type="button" className="act-solid" onClick={() => save('published')} disabled={busy}>{original?.status === 'published' ? (en ? 'Update live story' : '更新已发布新闻') : en ? 'Publish' : '发布新闻'}</button>}
          {original?.status !== 'published' && <button type="button" className={imported ? 'act-solid' : undefined} onClick={() => save('draft')} disabled={busy}>{imported ? (en ? 'Import as draft' : '导入为草稿') : en ? 'Save draft' : '存草稿'}</button>}
        </>}
        <button type="button" onClick={onClose} disabled={write.isPending}>{en ? 'Cancel' : '取消'}</button>
        {write.isPending && <span role="status">{en ? 'Saving…' : '正在保存…'}</span>}
      </div>
    </form>
  )
}
