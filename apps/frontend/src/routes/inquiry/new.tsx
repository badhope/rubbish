import { useState } from 'react'
import { createFileRoute, Link, Navigate, redirect, useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { Masthead } from '@/components/layout/masthead'
import { useAuth } from '@/hooks/use-auth'
import { getAuthState, type AuthUser } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
import { cleanDoi, inquiryStore, publishConcern, STANDINGS, type Standing } from '@/sec6/local/inquiry'
import { saveProblem } from '@/sec6/local/store'
import { SampleNote } from '@/sec6/shell/sample-note'

export const Route = createFileRoute('/inquiry/new')({
  beforeLoad: ({ location }) => {
    if (!getAuthState().isAuthenticated) throw redirect({ to: '/login', search: { redirect: location.pathname + location.searchStr } })
  },
  component: NewConcern,
})

type Field = 'field' | 'journal' | 'title' | 'doi' | 'authors' | 'institution' | 'headline' | 'observation' | 'where' | 'evidence' | 'reportSource' | 'standingSource'
const EMPTY: Record<Field, string> = { field: '', journal: '', title: '', doi: '', authors: '', institution: '', headline: '', observation: '', where: '', evidence: '', reportSource: '', standingSource: '' }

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
  return user ? <ConcernForm key={user.id} user={user} /> : <Navigate to="/login" search={{ redirect: '/inquiry/new' }} replace />
}

function ConcernForm({ user }: { user: AuthUser }) {
  const en = useLang() === 'en'
  const navigate = useNavigate()
  const draftKey = `sec6.example.concern-draft.${user.id}`
  const [values, setValues] = useState(() => readDraft(draftKey))
  const { origin, standing } = values
  const update = (change: Partial<Draft>) => {
    const next = { ...values, ...change }
    setValues(next)
    keepDraft(draftKey, next)
  }
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  // Anything beyond a reader's own concern has to point at who said so.
  const needsSource = standing === 'investigation' || standing === 'finding' || standing === 'retraction'

  const labels: Record<Field, string> = en ? {
    field: 'Field', journal: 'Journal', title: 'Paper title', doi: 'DOI', authors: 'Authors', institution: 'University or institution', headline: 'The concern in one sentence',
    observation: 'What did you see?', where: 'Where in the paper?', evidence: 'Evidence, one item per line', reportSource: 'Where was it first reported?', standingSource: 'Who has announced this, and where?',
  } : {
    field: '领域', journal: '期刊', title: '论文标题', doi: 'DOI', authors: '作者', institution: '大学或机构', headline: '一句话说清质疑',
    observation: '你看到了什么？', where: '在论文的哪里？', evidence: '证据，一行一条', reportSource: '最早由谁报道？', standingSource: '由谁、在哪里公布的？',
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

  const publish = (event: React.FormEvent) => {
    event.preventDefault()
    const need = en ? 'Please fill this in.' : '这一项要写。'
    const next: Partial<Record<Field, string>> = {}
    for (const key of ['field', 'journal', 'title', 'doi', 'authors', 'institution', 'headline', 'observation', 'where', 'evidence'] as const) if (!values[key].trim()) next[key] = need
    const doi = cleanDoi(values.doi)
    if (values.doi.trim() && !doi) next.doi = en ? 'A DOI looks like 10.1234/abcd.' : 'DOI 的样子是 10.1234/abcd。'
    if (origin === 'reported' && !values.reportSource.trim()) next.reportSource = need
    if (needsSource && !values.standingSource.trim()) next.standingSource = en ? 'This standing needs a public source.' : '选这一类需要写明公开来源。'
    setErrors(next)
    const firstWrong = (Object.keys(next) as Field[])[0]
    if (firstWrong) {
      document.getElementById(`concern-${firstWrong}`)?.focus()
      return
    }
    if (!doi) return
    const id = publishConcern({
      paper: { field: values.field.trim(), journal: values.journal.trim(), title: values.title.trim(), doi, authors: values.authors.trim(), institution: values.institution.trim(), year: 0 },
      origin, ...(origin === 'reported' ? { reportSource: values.reportSource.trim() } : {}),
      standing, ...(needsSource ? { standingSource: values.standingSource.trim() } : {}),
      headline: values.headline.trim(), observation: values.observation.trim(), where: values.where.trim(),
      evidence: values.evidence.split('\n').map((line) => line.trim()).filter(Boolean),
      authorId: user.id, authorName: user.display_name || user.username,
    })
    if (!id) {
      toast.error(saveProblem(inquiryStore, en))
      return
    }
    keepDraft(draftKey, null)
    toast.success(en ? 'Your concern is published in this browser' : '质疑已在这个浏览器里发布')
    void navigate({ to: '/inquiry/$concernId', params: { concernId: id } })
  }

  return (
    <div className="new-concern" data-i18n-skip>
      <Masthead className="page-board" placeRow={false} title={en ? 'Raise a concern' : '提出质疑'}
        note={en ? 'Name the paper, say what you saw, and show where. Write so that another reader can check it.' : '写明论文、你看到了什么、在哪里。写到别人能照着核对的程度。'}
        back={<Link to="/inquiry" className="masthead-back"><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{en ? 'All concerns' : '全部质疑'}</Link>} />
      <form onSubmit={publish} noValidate>
        <fieldset className="form-block">
          <legend>{en ? 'The paper' : '论文'}</legend>
          {box('title')}
          <div className="form-pair">{box('doi', { placeholder: '10.1234/abcd', hint: en ? 'A doi.org link works too.' : '也可以粘贴 doi.org 链接。' })}{box('journal')}</div>
          <div className="form-pair">{box('field', { placeholder: en ? 'Plant science' : '例如：植物科学' })}{box('institution')}</div>
          {box('authors')}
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
          {needsSource && box('standingSource')}
        </fieldset>

        <p className="form-end">
          <button type="submit" className="act-solid">{en ? 'Publish the concern' : '发布质疑'}</button>
          <Link to="/guidelines" search={{ section: 'inquiry', from: '/inquiry/new' }} hash="rules-inquiry">{en ? 'Rules for Inquiry' : '质疑交锋的规则'}</Link>
        </p>
        <SampleNote zh="发布后只存在这个浏览器里。请用虚构的论文试用，不要填真实的人和论文。" en="Publishing keeps this in your browser only. Please try it with a fictional paper, not real people or papers." />
      </form>
    </div>
  )
}
