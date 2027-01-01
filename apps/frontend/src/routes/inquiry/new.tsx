import { useState } from 'react'
import { readLegacyConcerns } from '@/sec6/local/inquiry'
import { createFileRoute, Link, Navigate, redirect, useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { Masthead } from '@/components/layout/masthead'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState, type AuthUser } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
import { cleanDoi, STANDINGS, numeric, type Standing } from '@/sec6/inquiry/types'
import { useInquiryWrite, inquiryProblem } from '@/sec6/inquiry/api'
import { useResource } from '@/hooks/api/use-modules'
import '@/sec6/inquiry/inquiry.css'

export const Route = createFileRoute('/inquiry/new')({
  beforeLoad: ({ location }) => {
    if (!getAuthState().isAuthenticated) throw redirect({ to: '/login', search: { redirect: location.pathname + location.searchStr } })
  },
  validateSearch: (search: Record<string, unknown>) => ({ resource: numeric(search.resource) } as { resource?: number }),
  component: NewConcern,
})

type Field = 'field' | 'journal' | 'title' | 'doi' | 'authors' | 'institution' | 'headline' | 'observation' | 'where' | 'evidence' | 'reportSource' | 'standingSource' | 'retractionReason'
const EMPTY: Record<Field, string> = { field: '', journal: '', title: '', doi: '', authors: '', institution: '', headline: '', observation: '', where: '', evidence: '', reportSource: '', standingSource: '', retractionReason: '' }

type Draft = Record<Field, string> & { origin: 'original' | 'reported'; standing: Standing }

// A reload or a trip to the rules must not change a report into a first-hand claim.
function readDraft(key: string): Draft {
  const draft: Draft = { ...EMPTY, origin: 'original', standing: 'unverified' }
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(key) ?? '{}') as Partial<Draft>
    for (const field of Object.keys(EMPTY) as Field[]) {
      if (typeof saved[field] === 'string') draft[field] = saved[field]
    }
    if (saved.origin === 'reported') draft.origin = saved.origin
    if (typeof saved.standing === 'string' && Object.hasOwn(STANDINGS, saved.standing)) draft.standing = saved.standing
  } catch {
    // Storage is optional.
  }
  return draft
}
function keepDraft(key: string, values: Draft | null) {
  try {
    if (values) window.sessionStorage.setItem(key, JSON.stringify(values))
    else window.sessionStorage.removeItem(key)
  } catch {
    // Without storage the form still works; it just does not survive leaving the page.
  }
}

function NewConcern() {
  const { user } = useAuth()
  const { resource } = Route.useSearch()
  return user ? <ConcernForm key={user.id + ':' + resource} resource={resource} user={user} /> : <Navigate to="/login" search={{ redirect: '/inquiry/new' }} replace />
}

function ConcernForm({ user, resource }: { user: AuthUser; resource?: number }) {
  const en = useLang() === 'en'
  const navigate = useNavigate()
  const draftKey = `si6.inquiry.draft.${user.id}.${resource ?? 'doi'}`
  const write = useInquiryWrite()
  const article = useResource(resource ?? 0)
  const [legacy] = useState(() => resource ? [] : readLegacyConcerns(user.id))
  const [values, setValues] = useState(() => readDraft(draftKey))
  const { origin, standing } = values
  const update = (change: Partial<Draft>) => {
    const next = { ...values, ...change }
    setValues(next)
    keepDraft(draftKey, next)
  }
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  // Anything beyond a reader's own concern has to point at who said so.
  const needsSource = standing === 'investigation' || standing === 'clarified' || standing === 'finding' || standing === 'retraction'
  const needsRetractionReason = standing === 'retraction'

  const labels: Record<Field, string> = en ? {
    field: 'Field', journal: 'Journal', title: 'Paper title', doi: 'DOI', authors: 'Authors', institution: 'University or institution', headline: 'The concern in one sentence',
    observation: 'What did you see?', where: 'Where in the paper?', evidence: 'Evidence, one item per line', reportSource: 'Where was it first reported?', standingSource: 'Who has announced this, and where?', retractionReason: 'Why was the paper retracted?',
  } : {
    field: '领域', journal: '期刊', title: '论文标题', doi: 'DOI', authors: '作者', institution: '大学或机构', headline: '一句话说清质疑',
    observation: '你看到了什么？', where: '在论文的哪里？', evidence: '证据，一行一条', reportSource: '最早由谁报道？', standingSource: '由谁、在哪里公布的？', retractionReason: '撤稿理由',
  }
  const set = (key: Field) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    update({ [key]: event.target.value })
    setErrors((all) => ({ ...all, [key]: undefined }))
  }
  const box = (key: Field, extra?: { hint?: string; rows?: number; placeholder?: string }) => {
    const id = `concern-${key}`
    const props = {
      id, value: values[key], onChange: set(key), placeholder: extra?.placeholder, 'aria-invalid': errors[key] ? true : undefined,
      'aria-describedby': [errors[key] && `${id}-error`, extra?.hint && `${id}-hint`].filter(Boolean).join(' ') || undefined,
    }
    return (
      <div className="form-field" data-field={key}>
        <label htmlFor={id}>{labels[key]}</label>
        {extra?.hint && <small id={`${id}-hint`}>{extra.hint}</small>}
        {extra?.rows ? <textarea rows={extra.rows} maxLength={3000} {...props} /> : <input type="text" maxLength={300} {...props} />}
        {errors[key] && <p className="form-error" id={`${id}-error`} role="alert">{errors[key]}</p>}
      </div>
    )
  }

  const publish = async (event: React.FormEvent) => {
    event.preventDefault()
    const need = en ? 'Please fill this in.' : '这一项要写。'
    const next: Partial<Record<Field, string>> = {}
    const required: Field[] = ['headline', 'observation', 'where', 'evidence']
    if (!resource) required.unshift('field', 'journal', 'title', 'doi', 'authors', 'institution')
    for (const key of required) if (!values[key].trim()) next[key] = need
    const evidence = values.evidence.split('\n').map(line => line.trim()).filter(Boolean)
    if (evidence.length > 24) next.evidence = en ? 'Use at most 24 items.' : '证据最多 24 条。'
    const doi = cleanDoi(values.doi)
    if (!resource && values.doi.trim() && (!doi || /^10\.5555\/sec6\.demo\./i.test(doi))) next.doi = en ? 'A DOI looks like 10.1234/abcd.' : 'DOI 的样子是 10.1234/abcd。'
    if (origin === 'reported' && !values.reportSource.trim()) next.reportSource = need
    if (needsSource && !values.standingSource.trim()) next.standingSource = en ? 'This standing needs a public source.' : '选这一类需要写明公开来源。'
    if (needsRetractionReason && !values.retractionReason.trim()) next.retractionReason = en ? 'Explain why the paper was retracted.' : '请写明撤稿理由（例如诚实错误或数据更正）。'
    setErrors(next)
    const firstWrong = (Object.keys(next) as Field[])[0]
    if (firstWrong) {
      document.getElementById(`concern-${firstWrong}`)?.focus()
      return
    }
    if (write.isPending || (resource ? !article.data || article.isError : !doi)) return
    const paper = { field: values.field, journal: values.journal, title: values.title, doi, authors: values.authors, institution: values.institution }
    try {
      await write.mutateAsync({ path: '/inquiries', data: {
        ...(resource ? { resourceId: resource } : { paper }),
        origin, ...(origin === 'reported' ? { reportSource: values.reportSource } : {}),
        standing, ...(needsSource ? { standingSource: values.standingSource } : {}),
        ...(needsRetractionReason ? { retractionReason: values.retractionReason.trim() } : {}),
        headline: values.headline, observation: values.observation, where: values.where, evidence,
      } })
      keepDraft(draftKey, null)
      toast.success(en ? 'Sent for review' : '已提交，待管理员审核')
      void navigate({ to: '/inquiry', search: { view: 'mine' }, replace: true })
    } catch { /* The form preserves the draft and displays the error below. */ }
  }

  return (
    <div className="new-concern" data-i18n-skip>
      <Masthead className="page-board" placeRow={false} title={en ? 'Raise a concern' : '提出质疑'}
        note={en ? 'Name the paper, say what you saw, and show where. Write so that another reader can check it.' : '写明论文、你看到了什么、在哪里。写到别人能照着核对的程度。'}
        back={<Link to="/inquiry" className="masthead-back"><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{en ? 'All concerns' : '全部质疑'}</Link>} />
      {legacy === null && <p className="inquiry-help">{en ? 'Local previews could not be read. You can still start a new submission.' : '旧版本机记录暂时无法读取，仍可正常新建质疑。'}</p>}
      {!!legacy?.length && !Object.keys(EMPTY).some(k => values[k as Field]) && <details>
        <summary>{en ? 'Your local previews' : '你在本机的旧版预览'} ({legacy.length})</summary>
        <p className="inquiry-help">{en ? 'Review the text before submitting. Prior checks, replies and reports stay on this device.' : '选中一份旧稿核对内容，确认后再提交审核。旧版的核对、回应和举报不会上传。'}</p>
        {legacy.map((record, i) => <p className="settle" key={i}><button type="button" onClick={() => update(record)}>{record.headline}</button></p>)}
      </details>}
      <form onSubmit={publish} noValidate>
        <fieldset className="form-block">
          <legend>{en ? 'The paper' : '论文'}</legend>
          {resource ? <div className="linked-paper">
            {article.isError ? <p role="alert">{en ? 'Paper unavailable.' : '这篇论文无法读取，请返回核对。'}</p> :
              article.data ? <Link to="/catalog/$resourceId" params={{ resourceId: String(resource) }}>{article.data.title} ↗</Link> :
                <p role="status">{en ? 'Loading…' : '正在读取论文…'}</p>}
            <p>{en ? 'The site will attach the bibliographic record.' : '论文资料自动从本站文库关联，无需重新录入。'}</p>
          </div> : <>
          {box('title')}
          <div className="form-pair">{box('doi', { placeholder: '10.1234/abcd', hint: en ? 'A doi.org link works too.' : '也可以粘贴 doi.org 链接。' })}{box('journal')}</div>
          <div className="form-pair">{box('field', { placeholder: en ? 'Plant science' : '例如：植物科学' })}{box('institution')}</div>
          {box('authors')}</>}
        </fieldset>

        <fieldset className="form-block">
          <legend>{en ? 'The concern' : '质疑'}</legend>
          <div className="form-choice" role="radiogroup" aria-label={en ? 'Where it comes from' : '来源'}>
            {([['original', en ? 'I saw it myself' : '我自己发现的', en ? 'A first-hand observation' : '原始观察'], ['reported', en ? 'It was already reported' : '已经有人报道', en ? 'You are pointing to an earlier report' : '你在转述已有的报道']] as const).map(([value, name, about]) => (
              <label key={value}><input type="radio" name="origin" checked={origin === value} onChange={() => update({ origin: value })} /><span><b>{name}</b><small>{about}</small></span></label>
            ))}
          </div>
          {origin === 'reported' && box('reportSource', { hint: en ? 'A link, a journal notice or a publication, with its date.' : '链接、期刊公告或报道，写上日期。' })}
          {box('headline')}
          {box('observation', { rows: 5, hint: en ? 'Keep what you saw apart from what you think it means.' : '把看到的和推测的分开写。' })}
          {box('where', { placeholder: en ? 'Page 6, Figure 2 and its caption' : '例如：第 6 页，图 2 及图注' })}
          {box('evidence', { rows: 4 })}
        </fieldset>

        <fieldset className="form-block">
          <legend>{en ? 'What kind of matter is this?' : '这属于哪一类？'}</legend>
          <div className="form-choice form-standings">
            {(Object.keys(STANDINGS) as Standing[]).map((key) => (
              <label key={key}><input type="radio" name="standing" checked={standing === key} onChange={() => update({ standing: key })} />
                <span><b>{en ? STANDINGS[key].en : STANDINGS[key].zh}</b><small>{en ? STANDINGS[key].enMeans : STANDINGS[key].zhMeans}</small></span></label>
            ))}
          </div>
          {needsSource && box('standingSource', { hint: en ? 'Link, journal notice or institution announcement, with a date.' : '链接、期刊公告或机构通报，写上日期。' })}
          {needsRetractionReason && box('retractionReason', { rows: 3, hint: en ? 'For example an honest error, image duplication or a data correction. Do not allege misconduct here unless an institution has found it.' : '例如诚实错误、图片重复或数据更正；如无机构认定，请不要在这里指称学术不端。' })}
        </fieldset>

        <p className="inquiry-help">{en ? 'A site administrator reviews submissions before publication. Your display name and evidence will be public. Omit private details.' : '管理员审核通过后，署名和证据会公开。请勿填写无关个人信息。'}</p>
        {write.isError && <p className="form-error" role="alert">{inquiryProblem(write.error, en)}</p>}
        <p className="form-end">
          <button type="submit" disabled={write.isPending || (!!resource && (!article.data || article.isError))} className="act-solid">{en ? 'Submit for review' : '提交审核'}</button>
          <Link to="/guidelines" search={{ section: 'inquiry', from: '/inquiry/new' }} hash="rules-inquiry">{en ? 'Rules for Inquiry' : '质疑交锋的规则'}</Link>
        </p>
      </form>
    </div>
  )
}
