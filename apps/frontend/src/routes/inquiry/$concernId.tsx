import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { Masthead } from '@/components/layout/masthead'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import { useInquiry, useInquiryWrite, inquiryProblem } from '@/sec6/inquiry/api'
import { Decision, Evidence, EntryView } from '@/sec6/inquiry/queue'
import { cleanDoi, entryName, keys, numeric, pageNumber, STANDINGS, type Detail, type EntryKind, type Standing } from '@/sec6/inquiry/types'

export const Route = createFileRoute('/inquiry/$concernId')({
  validateSearch: (s: Record<string, unknown>): { page?: number } => ({ page: pageNumber(s.page) }),
  component: ConcernPage,
})

function ConcernPage() {
  const en = useLang() === 'en'
  const { concernId } = Route.useParams()
  const { page = 1 } = Route.useSearch()
  const id = numeric(concernId)
  const { user, isAdmin } = useAuth()
  const navigate = Route.useNavigate()
  const detail = useInquiry<Detail>('/inquiries/' + id + '?offset=' + (page - 1) * 50, !!id)
  const item = detail.data
  const back = <Link to="/inquiry" className="masthead-back"><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{en ? 'All concerns' : '全部质疑'}</Link>
  if (!id || detail.isError || !item) {
    const busy = !!id && detail.isPending
    return <div data-i18n-skip>
      <Masthead className="page-board" placeRow={false} back={back} title={en ? 'Inquiry' : '质疑交锋'} />
      <div className="front-empty" role={busy ? 'status' : 'alert'}>
        <p>{busy ? (en ? 'Loading…' : '正在读取记录…') :
          !id ? (en ? 'No such record.' : '没有这条公开记录。') : inquiryProblem(detail.error, en)}</p>
        {id && !busy && <button type="button" onClick={() => void detail.refetch()}>{en ? 'Retry' : '重试'}</button>}
      </div>
    </div>
  }
  const { paper } = item
  const facts = [
    [en ? 'Field' : '领域', paper.field], [en ? 'Journal' : '期刊', paper.journal],
    [en ? 'Authors' : '作者', paper.authors], [en ? 'Institution' : '机构', paper.institution],
    ['DOI', paper.doi],
  ].filter(([, value]) => value)
  const standing = STANDINGS[item.standing]
  const pending = item.own.filter(entry => entry.state === 'pending')
  const leave = () => void navigate({ to: '/inquiry', replace: true })
  return <div className="inquiry-detail" data-i18n-skip>
    <Masthead className="page-board concern-board" placeRow={false} back={back}>
      <p className="concern-about">{en ? 'A concern about' : '针对这篇论文'}</p>
      <h1>{paper.title}</h1>
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {item.resourceId && <Link className="masthead-back" to="/catalog/$resourceId" params={{ resourceId: String(item.resourceId) }}>{en ? 'Read the paper' : '阅读原文'} ↗</Link>}
    </Masthead>
    <div className="concern-grid">
      <div className="concern-main">
        <section aria-labelledby="observation">
          <p className="concern-origin">
            {item.origin === 'original' ? (en ? 'First-hand observation' : '原始观察') : en ? 'From an earlier report' : '转述已有报道'}
            {item.name && ' · ' + item.name} · <time dateTime={item.at}>{formatDay(item.at, en)}</time>
          </p>
          <h2 id="observation">{item.headline}</h2>
          <p className="means">
            <b className="standing" data-standing={item.standing}>{en ? standing.en : standing.zh}</b>
            {' '}{en ? standing.enMeans : standing.zhMeans}
          </p>
          <Evidence item={item} />
        </section>
        <section aria-labelledby="records">
          <h2 id="records">{en ? 'Replies and checks' : '回应与核对'}</h2>
          {user ? <Participate key={user.id + ':' + item.id} item={item} /> :
            <Link className="more-link" to="/login" search={{ redirect: '/inquiry/' + item.id }}>{en ? 'Sign in to contribute' : '登录后参与'}</Link>}
          {!!pending.length && <p className="inquiry-help">
            <Link to="/inquiry" search={{ view: 'mine', panel: 'entries' }}>{en ? 'You have submissions in review. View receipts' : '你有待审核的记录，查看进度'} ↗</Link>
          </p>}
          {!item.entries.length && <p className="inquiry-help">{en ? 'No public entries on this page.' : '本页暂无公开记录。'}</p>}
          {item.entries.map(entry => <div key={entry.id + ':' + entry.revision}>
            <EntryView item={entry} />
            <Decision item={entry} admin={isAdmin && !entry.mine} />
          </div>)}
          <nav className="inquiry-nav" aria-label={en ? 'Record pages' : '记录分页'}>
            {page > 1 && <Link to="/inquiry/$concernId" params={{ concernId }} search={{ page: page - 1 }}>{en ? 'Previous' : '上一页'}</Link>}
            {item.hasMore && <Link to="/inquiry/$concernId" params={{ concernId }} search={{ page: page + 1 }}>{en ? 'Next' : '下一页'}</Link>}
          </nav>
        </section>
      </div>
      <aside>
        <div>
          <Link className="more-link" to="/guidelines" search={{ section: 'inquiry', from: '/inquiry/' + item.id }} hash="rules-inquiry">{en ? 'Rules for Inquiry' : '质疑交锋的规则'} ↗</Link>
          {item.resourceId && <p><Link className="more-link" to="/inquiry" search={{ resource: item.resourceId }}>{en ? 'All concerns about this paper' : '这篇论文的全部质疑'}</Link></p>}
        </div>
        {isAdmin && <StandingForm key={'standing:' + item.id + ':' + item.revision} item={item} />}
        <Decision key={'decision:' + item.id + ':' + item.revision} item={item} admin={isAdmin && !item.mine} after={leave} />
      </aside>
    </div>
    {isAdmin && <div className="inquiry-admin-edit-wide"><AdminEditForm key={'edit:' + item.id + ':' + item.revision} item={item} /></div>}
  </div>
}

type Kind = Exclude<EntryKind, 'standing' | 'edit'>

function Participate({ item }: { item: Detail }) {
  const en = useLang() === 'en'
  const write = useInquiryWrite()
  const [draft, setDraft] = useState<{ kind: Kind; revision: number; body: string; note: string }>()
  const signal = item.own.some(entry => entry.kind === 'report' || entry.kind === 'check')
  const actions: Kind[] = ['response']
  if (item.mine && !item.own.some(entry => entry.kind === 'correction')) actions.push('correction')
  if (!item.mine && !signal) actions.push('check', 'report')
  if (!draft) return <>
    <div className="settle">{actions.map(kind => <button key={kind} type="button" onClick={() => {
      write.reset()
      setDraft({ kind, revision: item.revision, body: kind === 'correction' ? item.observation : '', note: '' })
    }}>{entryName(kind, en)}</button>)}</div>
    {signal && <p className="inquiry-help"><Link to="/inquiry" search={{ view: 'mine', panel: 'entries' }}>{en ? 'View or withdraw your check or report' : '查看或撤回我的核对、举报'}</Link></p>}
  </>
  const { kind, body, note } = draft
  const needNote = kind === 'report' || kind === 'correction'
  const prompt = {
    response: en ? 'Reply to the concern. Confirmed site authors are labelled automatically.' : '回应具体问题。站内已确认的论文作者会自动标注身份。',
    check: en ? 'Explain what you checked, how to reproduce it and what you found.' : '写明核对的原始材料、复核步骤和结果。',
    report: en ? 'What is incorrect? Only independent administrators can review this report.' : '请指出哪一处有误。举报内容仅交由无关的管理员复核。',
    correction: en ? 'Revise the observation. Both versions and the reason will be public.' : '修改观察内容。更正前后两版和理由会一并公开。',
  }[kind]
  const stale = draft.revision !== item.revision
  const disabled = write.isPending || stale || !body.trim() || needNote && !note.trim() || kind === 'correction' && body.trim() === item.observation
  return <form className="record-form" onSubmit={async event => {
    event.preventDefault()
    if (disabled) return
    try {
      await write.mutateAsync({ path: '/inquiries/' + item.id + '/entries', data: draft })
      setDraft(undefined)
      toast.success(en ? 'Sent for review' : '已提交，等待复核')
    } catch { /* Keep the text on a failed or stale submission. */ }
  }}>
    <p>{prompt}</p>
    {kind !== 'report' && <p className="fine">{en ? 'Published with your name after review.' : '管理员审核通过后，将连同署名公开。'}</p>}
    <label>{entryName(kind, en)}
      <textarea rows={4} maxLength={3000} required value={body} onChange={e => setDraft({ ...draft, body: e.target.value })} />
    </label>
    {needNote && <label>{kind === 'report' ? (en ? 'Private evidence' : '举报依据') : (en ? 'Reason' : '更正理由')}
      <textarea rows={3} maxLength={3000} required value={note} onChange={e => setDraft({ ...draft, note: e.target.value })} />
    </label>}
    {stale ? <p role="alert">{en ? 'The concern has changed. Review the latest version before submitting.' : '质疑已变更，请先核对最新内容。'}
      <button type="button" onClick={() => setDraft({ ...draft, revision: item.revision })}>{en ? 'I reviewed it' : '我已核对'}</button></p>
      : write.isError && <p className="form-error" role="alert">{inquiryProblem(write.error, en)}</p>}
    <div className="settle">
      <button type="submit" disabled={disabled}>{kind === 'report' ? (en ? 'Send privately' : '私密提交') : (en ? 'Submit for review' : '提交审核')}</button>
      <button type="button" disabled={write.isPending} onClick={() => setDraft(undefined)}>{en ? 'Cancel' : '取消'}</button>
    </div>
  </form>
}

function StandingForm({ item }: { item: Detail }) {
  const en = useLang() === 'en'
  const write = useInquiryWrite()
  const [standing, setStanding] = useState(item.standing)
  const [source, setSource] = useState(item.standingSource)
  const [reason, setReason] = useState(item.retractionReason ?? '')
  const needsSource = !['unverified', 'disagreement'].includes(standing)
  const needsReason = standing === 'retraction'
  const disabled = write.isPending || (needsSource && !source.trim()) || (needsReason && !reason.trim())
    || (standing === item.standing && source.trim() === item.standingSource && (!needsReason || reason.trim() === (item.retractionReason ?? '')))
  return <details>
    <summary>{en ? 'Update classification' : '调整分类'}</summary>
    <form className="record-form" onSubmit={async event => {
      event.preventDefault()
      if (disabled) return
      try {
        await write.mutateAsync({ path: '/studio/inquiries/' + item.id + '/standing',
          data: { revision: item.revision, standing, standingSource: source.trim(), retractionReason: needsReason ? reason.trim() : '' } })
        toast.success(en ? 'Classification updated' : '分类已更新')
      } catch { /* Display inline. */ }
    }}>
      <label>{en ? 'Classification' : '分类'}
        <select value={standing} onChange={e => { setStanding(e.target.value as Standing); setSource(''); setReason('') }}>
          {keys.map(key => <option key={key} value={key}>{STANDINGS[key][en ? 'en' : 'zh']}</option>)}
        </select>
      </label>
      <label>{en ? 'Public source' : '公开来源'}
        <textarea rows={3} value={source} maxLength={300} required={needsSource} onChange={e => setSource(e.target.value)} />
      </label>
      {needsReason && <label>{en ? 'Retraction reason (public)' : '撤稿理由（公开）'}
        <textarea rows={3} value={reason} maxLength={1000} required onChange={e => setReason(e.target.value)} placeholder={en ? 'Why was the paper retracted? Describe the notice or reason without alleging misconduct it did not find.' : '写明撤稿原因，例如诚实错误、数据更正或图片重复；不要写机构未认定的不端指控。'} />
      </label>}
      {write.isError && <p className="form-error" role="alert">{inquiryProblem(write.error, en)}</p>}
      <button className="act-solid" type="submit" disabled={disabled}>{en ? 'Publish update' : '公开变更'}</button>
    </form>
  </details>
}

function AdminEditForm({ item }: { item: Detail }) {
  const en = useLang() === 'en'
  const write = useInquiryWrite()
  const [paper, setPaper] = useState({ ...item.paper, year: String(item.paper.year ?? 0) })
  const [headline, setHeadline] = useState(item.headline)
  const [observation, setObservation] = useState(item.observation)
  const [where, setWhere] = useState(item.where)
  const [evidence, setEvidence] = useState(item.evidence.join('\n'))
  const [origin, setOrigin] = useState(item.origin)
  const [reportSource, setReportSource] = useState(item.reportSource)
  const [standing, setStanding] = useState(item.standing)
  const [standingSource, setStandingSource] = useState(item.standingSource)
  const [retractionReason, setRetractionReason] = useState(item.retractionReason ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const needsSource = !['unverified', 'disagreement'].includes(standing)
  const needsReason = standing === 'retraction'
  const label = (zh: string, english: string) => (en ? english : zh)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (write.isPending) return
    const lines = evidence.split('\n').map(line => line.trim()).filter(Boolean)
    const year = Number(paper.year)
    if (!headline.trim() || !observation.trim() || !where.trim()) { setError(label('标题、观察内容和位置都要填写。', 'Headline, observation and location are required.')); return }
    if (lines.length === 0) { setError(label('至少保留一条证据。', 'Keep at least one piece of evidence.')); return }
    if (lines.length > 24) { setError(label('证据最多 24 条。', 'Use at most 24 evidence items.')); return }
    if (!paper.title.trim() || !paper.authors.trim() || !paper.institution.trim() || !paper.field.trim() || !paper.journal.trim()) { setError(label('论文信息中的标题、作者、机构、领域和期刊都要填写。', 'Paper title, authors, institution, field and journal are required.')); return }
    const doi = cleanDoi(paper.doi)
    if (!doi) { setError(label('论文 DOI 格式不正确，例如 10.1234/abcd。', 'Enter a valid DOI such as 10.1234/abcd.')); return }
    if (!Number.isInteger(year) || year < 0 || year > 9999) { setError(label('年份应为 0–9999 的整数。', 'Year must be an integer from 0 to 9999.')); return }
    if (origin === 'reported' && !reportSource.trim()) { setError(label('转述报道需填写最早来源。', 'Reported concerns need the original report source.')); return }
    if (needsSource && !standingSource.trim()) { setError(label('这个分类需要公开来源。', 'This classification needs a public source.')); return }
    if (needsReason && !retractionReason.trim()) { setError(label('撤稿分类需要填写撤稿理由。', 'Retraction needs a reason.')); return }
    setError(null)
    try {
      await write.mutateAsync({ path: '/studio/inquiries/' + item.id + '/edit', data: {
        revision: item.revision,
        paper: { ...paper, year, doi },
        headline: headline.trim(), observation: observation.trim(), where: where.trim(), evidence: lines,
        origin, reportSource: reportSource.trim(),
        standing, standingSource: standingSource.trim(), retractionReason: needsReason ? retractionReason.trim() : '',
        note: note.trim(),
      } })
      toast.success(en ? 'Public record updated' : '公开内容已更新')
    } catch { /* Display inline. */ }
  }

  const text = (id: string, labelText: string, value: string, setter: (v: string) => void, opts?: { rows?: number; maxLength?: number; placeholder?: string }) => (
    <label htmlFor={id}>{labelText}
      {opts?.rows ? <textarea id={id} rows={opts.rows} maxLength={opts.maxLength} value={value} placeholder={opts?.placeholder} onChange={e => setter(e.target.value)} />
        : <input id={id} type="text" maxLength={opts?.maxLength ?? 300} value={value} placeholder={opts?.placeholder} onChange={e => setter(e.target.value)} />}
    </label>
  )

  return <details className="inquiry-admin-edit">
    <summary>{en ? 'Edit public content (administrator)' : '编辑公开内容（管理员）'}</summary>
    <form className="record-form inquiry-edit-form" onSubmit={(event) => void submit(event)} noValidate>
      <p className="fine">{en ? 'Each save records an administrative revision in the public timeline. Leave the note empty unless a short explanation helps readers.' : '每次保存都会在公开时间线留下一条管理员修订记录；修订说明选填，简短说明改了什么即可。'}</p>
      <fieldset className="form-block"><legend>{en ? 'The paper' : '论文信息'}</legend>
        <div className="form-pair">
          {text('edit-paper-title', en ? 'Paper title' : '论文标题', paper.title, value => setPaper(p => ({ ...p, title: value })))}
          {text('edit-paper-doi', 'DOI', paper.doi, value => setPaper(p => ({ ...p, doi: value })), { placeholder: '10.1234/abcd' })}
        </div>
        {text('edit-paper-authors', en ? 'Authors' : '作者', paper.authors, value => setPaper(p => ({ ...p, authors: value })))}
        <div className="form-pair">
          {text('edit-paper-institution', en ? 'Institution' : '机构', paper.institution, value => setPaper(p => ({ ...p, institution: value })))}
          {text('edit-paper-field', en ? 'Field' : '领域', paper.field, value => setPaper(p => ({ ...p, field: value })))}
        </div>
        <div className="form-pair">
          {text('edit-paper-journal', en ? 'Journal' : '期刊', paper.journal, value => setPaper(p => ({ ...p, journal: value })))}
          {text('edit-paper-year', en ? 'Year' : '年份', paper.year, value => setPaper(p => ({ ...p, year: value })), { maxLength: 4, placeholder: '2024' })}
        </div>
      </fieldset>
      <fieldset className="form-block"><legend>{en ? 'The concern' : '质疑内容'}</legend>
        {text('edit-headline', en ? 'Headline' : '一句话说清质疑', headline, setHeadline)}
        {text('edit-observation', en ? 'Observation' : '观察内容', observation, setObservation, { rows: 4, maxLength: 3000 })}
        {text('edit-where', en ? 'Where in the paper' : '在论文的哪里', where, setWhere)}
        {text('edit-evidence', en ? 'Evidence, one per line' : '证据，一行一条', evidence, setEvidence, { rows: 4, maxLength: 3000 })}
        <label htmlFor="edit-origin">{en ? 'Observation origin' : '观察来源'}
          <select id="edit-origin" value={origin} onChange={e => setOrigin(e.target.value as 'original' | 'reported')}>
            <option value="original">{en ? 'First-hand observation' : '原始观察'}</option>
            <option value="reported">{en ? 'From an earlier report' : '转述已有报道'}</option>
          </select>
        </label>
        {origin === 'reported' && text('edit-report-source', en ? 'First reported by' : '最早由谁报道', reportSource, setReportSource)}
      </fieldset>
      <fieldset className="form-block"><legend>{en ? 'Public classification' : '公开分类'}</legend>
        <label htmlFor="edit-standing">{en ? 'Classification' : '分类'}
          <select id="edit-standing" value={standing} onChange={e => setStanding(e.target.value as Standing)}>
            {keys.map(key => <option key={key} value={key}>{STANDINGS[key][en ? 'en' : 'zh']}</option>)}
          </select>
        </label>
        {needsSource && text('edit-standing-source', en ? 'Public source' : '公开来源', standingSource, setStandingSource, { rows: 2, maxLength: 300 })}
        {needsReason && text('edit-retraction-reason', en ? 'Retraction reason' : '撤稿理由', retractionReason, setRetractionReason, { rows: 3, maxLength: 1000 })}
      </fieldset>
      {text('edit-note', en ? 'Revision note (optional)' : '修订说明（选填）', note, setNote, { rows: 2, maxLength: 500, placeholder: en ? 'What changed, for readers of the public timeline.' : '简短说明这次改了什么，会显示在公开的修订记录里。' })}
      {(error || write.isError) && <p className="form-error" role="alert">{error ?? inquiryProblem(write.error, en)}</p>}
      <button className="act-solid" type="submit" disabled={write.isPending}>{write.isPending ? (en ? 'Saving…' : '正在保存…') : en ? 'Save public edit' : '保存公开修订'}</button>
    </form>
  </details>
}
