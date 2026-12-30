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
import { entryName, keys, numeric, pageNumber, STANDINGS, type Detail, type EntryKind, type Standing } from '@/sec6/inquiry/types'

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
        {isAdmin && <StandingForm key={item.id + ':' + item.revision} item={item} />}
        <Decision key={item.id + ':' + item.revision} item={item} admin={isAdmin && !item.mine} after={leave} />
      </aside>
    </div>
  </div>
}

type Kind = Exclude<EntryKind, 'standing'>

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
  const needsSource = !['unverified', 'disagreement'].includes(standing)
  const disabled = write.isPending || (needsSource && !source.trim()) || (standing === item.standing && source.trim() === item.standingSource)
  return <details>
    <summary>{en ? 'Update classification' : '调整分类'}</summary>
    <form className="record-form" onSubmit={async event => {
      event.preventDefault()
      if (disabled) return
      try {
        await write.mutateAsync({ path: '/studio/inquiries/' + item.id + '/standing',
          data: { revision: item.revision, standing, standingSource: source.trim() } })
        toast.success(en ? 'Classification updated' : '分类已更新')
      } catch { /* Display inline. */ }
    }}>
      <label>{en ? 'Classification' : '分类'}
        <select value={standing} onChange={e => { setStanding(e.target.value as Standing); setSource('') }}>
          {keys.map(key => <option key={key} value={key}>{STANDINGS[key][en ? 'en' : 'zh']}</option>)}
        </select>
      </label>
      <label>{en ? 'Public source' : '公开来源'}
        <textarea rows={3} value={source} maxLength={300} required={needsSource} onChange={e => setSource(e.target.value)} />
      </label>
      {write.isError && <p className="form-error" role="alert">{inquiryProblem(write.error, en)}</p>}
      <button className="act-solid" type="submit" disabled={disabled}>{en ? 'Publish update' : '公开变更'}</button>
    </form>
  </details>
}
