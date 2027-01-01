import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { toast } from 'sonner'
import { useLang } from '@/lib/i18n'
import { formatDay } from '../format'
import { inquiryProblem, useInquiry, useInquiryWrite } from './api'
import { entryName, stateName, STANDINGS, type Entry, type Item, type Page, type Panel, type QueueItem, type Standing } from './types'
import './inquiry.css'

export function Evidence({ item }: { item: Item }) {
  const en = useLang() === 'en'
  return <>
    <p className="observation">{item.observation}</p>
    {item.reportSource && <p className="report-source"><b>{en ? 'First reported by' : '最早见于'}</b> {item.reportSource}</p>}
    <p className="where"><b>{en ? 'Location' : '位置'}</b>{item.where}</p>
    <ol className="inquiry-evidence">
      {item.evidence.map((value, i) => <li key={i}>{value}</li>)}
    </ol>
    {item.standingSource && <p className="where"><b>{en ? 'Classification source' : '分类依据'}</b>
      {/^https?:\/\//i.test(item.standingSource.trim())
        ? <a href={item.standingSource.trim()} target="_blank" rel="noopener noreferrer">{item.standingSource.trim()}</a>
        : item.standingSource}
    </p>}
    {item.standing === 'retraction' && item.retractionReason && <p className="where"><b>{en ? 'Retraction reason' : '撤稿理由'}</b>{item.retractionReason}</p>}
  </>
}

export function EntryView({ item }: { item: Entry }) {
  const en = useLang() === 'en'
  const standing = (value: string) => STANDINGS[value as Standing]?.[en ? 'en' : 'zh'] ?? value
  const correction = item.kind === 'correction'
  const change = item.kind === 'standing'
  const edit = item.kind === 'edit'
  return <div className="reply" data-author={item.role === 'author' || undefined}>
    <p><b>{entryName(item.kind, en)}</b>{item.name}
      {item.role === 'author' && <span>{en ? 'Verified author' : '论文作者'}</span>}
      {item.role === 'admin' && <span>{en ? 'Administrator' : '管理员'}</span>}
      <time dateTime={item.at}>{formatDay(item.at, en)}</time>
    </p>
    {change ? <p>{standing(item.previous)} → {standing(item.body)}</p>
      : correction ? <div className="correction"><dl>
        <div><dt>{en ? 'Before' : '原文'}</dt><dd><del>{item.previous}</del></dd></div>
        <div><dt>{en ? 'After' : '更正为'}</dt><dd><ins>{item.body}</ins></dd></div>
      </dl></div> : <p className="inquiry-text">{item.body}</p>}
    {item.note && <p className="inquiry-text"><b>{correction ? (en ? 'Reason' : '更正原因') : edit ? (en ? 'Note' : '修订说明') : (en ? 'Evidence' : '依据')}</b> {item.note}</p>}
  </div>
}

type Choice = 'approve' | 'decline' | 'withdraw'

export function Decision({ item, admin = false, after }: { item: QueueItem; admin?: boolean; after?: () => void }) {
  const en = useLang() === 'en'
  const write = useInquiryWrite()
  const [choice, setChoice] = useState<Choice>()
  const [reason, setReason] = useState('')
  const entry = 'kind' in item
  const report = entry && item.kind === 'report'
  const pending = item.state === 'pending'
  if (!admin && !item.mine || !pending && item.state !== 'published') return null
  if (entry && (item.kind === 'standing' || item.kind === 'edit' || (!pending && item.kind === 'correction'))) return null
  const title = (value: Choice) => {
    if (value === 'withdraw') return pending ? (en ? 'Cancel submission' : '撤回申请') : (en ? 'Take down' : '撤下')
    if (value === 'decline') return en ? 'Decline' : '不通过'
    return report ? (en ? 'Uphold and take down' : '举报成立并撤下质疑') : (en ? 'Approve' : '审核通过')
  }
  const needReason = admin && (choice !== 'approve' || report)
  const path = (admin ? '/studio/' : '/me/') + (entry ? 'inquiry-entries/' : 'inquiries/') + item.id + (admin ? '/review' : '/withdraw')
  const choices: Choice[] = admin && pending ? ['approve', 'decline'] : ['withdraw']
  if (!choice) return <div className="settle">{choices.map(value =>
    <button key={value} type="button" onClick={() => { write.reset(); setChoice(value) }}>{title(value)}</button>)}</div>
  return <form className="record-form" onSubmit={async event => {
    event.preventDefault()
    if (write.isPending || needReason && !reason.trim()) return
    try {
      await write.mutateAsync({ path, data: {
        revision: item.revision, ...(admin ? { action: choice } : {}), ...(needReason ? { reason: reason.trim() } : {}),
      } })
      setChoice(undefined)
      setReason('')
      toast.success(en ? 'Record updated' : '记录已更新')
      after?.()
    } catch { /* Keep the decision open for review. */ }
  }}>
    <p>{title(choice)} · {entry ? entryName(item.kind, en) : item.headline}</p>
    {!entry && choice === 'withdraw' && !pending &&
      <p>{en ? 'This also removes the public discussion.' : '撤下后，相关回应和核对也将停止公开。'}</p>}
    {needReason && <label>{en ? 'Reason, visible to the submitter' : '处理理由，提交人可见'}
      <textarea required maxLength={500} rows={3} value={reason} onChange={event => setReason(event.target.value)} />
    </label>}
    {write.isError && <p role="alert" className="form-error">{inquiryProblem(write.error, en)}</p>}
    <div className="settle">
      <button type="submit" disabled={write.isPending || needReason && !reason.trim()}>{en ? 'Confirm' : '确认'}</button>
      <button type="button" disabled={write.isPending} onClick={() => { setChoice(undefined); setReason('') }}>{en ? 'Cancel' : '取消'}</button>
    </div>
  </form>
}

function PaperReview({ item }: { item: Item }) {
  const en = useLang() === 'en'
  const p = item.paper
  return <>
    <h3>{item.headline}</h3>
    <p className="concern-meta"><b>{STANDINGS[item.standing][en ? 'en' : 'zh']}</b>
      {item.origin === 'original' ? (en ? 'First-hand' : '原始观察') : (en ? 'Reported' : '转述报道')}
    </p>
    <p className="concern-paper">
      <cite>{item.resourceId ? <Link to="/catalog/$resourceId" params={{ resourceId: String(item.resourceId) }}>{p.title} ↗</Link> : p.title}</cite>
      <small>{[p.authors, p.institution, p.journal, p.field, p.year || '', p.doi].filter(Boolean).join(' · ')}</small>
    </p>
    <Evidence item={item} />
  </>
}

export function Queue({ view, panel, page }: { view: 'mine' | 'queue'; panel: Panel; page: number }) {
  const en = useLang() === 'en'
  const admin = view === 'queue'
  const list = useInquiry<Page>((admin ? '/studio' : '/me') + '/inquiries?kind=' + panel + '&offset=' + (page - 1) * 20)
  const result = list.data
  return <section className="inquiry-queue">
    <h2>{admin ? (en ? 'Review queue' : '审核队列') : (en ? 'My submissions' : '我的记录')}</h2>
    <nav className="inquiry-nav" aria-label={en ? 'Record type' : '记录类型'}>
      <Link to="/inquiry" search={{ view }} aria-current={panel === 'inquiries' ? 'page' : undefined}>{en ? 'Concerns' : '质疑'}</Link>
      <Link to="/inquiry" search={{ view, panel: 'entries' }} aria-current={panel === 'entries' ? 'page' : undefined}>{en ? 'Replies, checks and reports' : '回应、核对与举报'}</Link>
    </nav>
    {admin && <p className="inquiry-help">{en ? 'Verify the paper, source and evidence before publication. Keep reports private.' : '请先核对论文、来源和证据，检查是否含有隐私信息。举报仅供复核。'}</p>}
    {list.isPending ? <p role="status">{en ? 'Loading…' : '正在读取记录…'}</p> :
      list.isError ? <p role="alert">{inquiryProblem(list.error, en)} <button onClick={() => void list.refetch()}>{en ? 'Retry' : '重试'}</button></p> :
      !result?.items.length ? <p role="status">{en ? 'No records on this page.' : '本页没有记录。'}</p> :
      result.items.map(item => {
        const entry = 'kind' in item
        const id = entry ? item.public && item.inquiryId : item.state === 'published' && item.id
        return <article className="inquiry-review" key={panel + ':' + item.id + ':' + item.revision}>
          <header className="concern-meta">
            <b>{stateName(item.state, en)}</b>
            {!entry && <>{item.name}<time dateTime={item.at}>{formatDay(item.at, en)}</time></>}
            {id && <Link to="/inquiry/$concernId" params={{ concernId: id }}>{en ? 'Open public record' : '查看公开记录'} ↗</Link>}
          </header>
          {entry ? <>
            {item.inquiry && <details><summary>{item.inquiry.headline}</summary><PaperReview item={item.inquiry} /></details>}
            <EntryView item={item} />
            {item.public === false && <p className="inquiry-help">{en ? 'The original concern is no longer public.' : '原质疑已停止公开。'}</p>}
          </> : <PaperReview item={item} />}
          {item.reason && <p className="inquiry-help">{item.reason === 'inquiry_report_upheld' ? (en ? 'Removed following review.' : '经举报复核后撤下。') : item.reason}</p>}
          <Decision item={item} admin={admin} />
        </article>
      })}
    <nav className="inquiry-nav" aria-label={en ? 'Record pages' : '记录分页'}>
      {page > 1 && <Link to="/inquiry" search={{ view, panel, page: page - 1 }}>{en ? 'Previous' : '上一页'}</Link>}
      {!list.isError && result?.hasMore && <Link to="/inquiry" search={{ view, panel, page: page + 1 }}>{en ? 'Next' : '下一页'}</Link>}
    </nav>
  </section>
}
