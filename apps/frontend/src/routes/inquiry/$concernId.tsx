import { useId, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Check, Flag, PencilLine } from 'lucide-react'
import { toast } from 'sonner'
import { Masthead } from '@/components/layout/masthead'
import { useAuth } from '@/hooks/use-auth'
import { canEdit } from '@/lib/places'
import { useLang } from '@/lib/i18n'
import { formatDay } from '@/sec6/format'
import {
  addResponse, correct, historyOf, inquiryStore, recordCheck, reportFalse, maySettle, settleReport, signalOf, say, STANDINGS, withdrawCheck, withdrawReport,
  type Concern, type FalseReport, type HistoryItem, type Person,
} from '@/sec6/local/inquiry'
import { MossFigure } from '@/sec6/pages/moss-figure'
import { SampleNote } from '@/sec6/shell/sample-note'
import { saveProblem } from '@/sec6/local/store'

export const Route = createFileRoute('/inquiry/$concernId')({ component: ConcernPage })

const EVENTS: Record<HistoryItem['kind'], { zh: string; en: string }> = {
  raised: { zh: '提出质疑', en: 'raised the concern' },
  checked: { zh: '核对后记录“已核实”', en: 'checked the source and recorded “I verified this”' },
  reported: { zh: '指出质疑不实', en: 'reported the concern as false' },
  corrected: { zh: '更正了质疑的表述', en: 'corrected the wording' },
  responded: { zh: '发表回应', en: 'responded' },
}

function ConcernPage() {
  const en = useLang() === 'en'
  const { concernId } = Route.useParams()
  const concern = inquiryStore.use().find((item) => item.id === concernId)
  const back = <Link to="/inquiry" className="masthead-back"><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{en ? 'All concerns' : '全部质疑'}</Link>

  if (!concern) {
    return (
      <div data-i18n-skip>
        <Masthead className="page-board" placeRow={false} back={back} title={en ? 'This concern is not here' : '这里没有这条质疑'} />
        <p className="front-empty">{en ? 'Examples live in one browser. If someone sent you this address, their record is in theirs.' : '示例记录只存在各自的浏览器里。如果这个地址是别人发给你的，记录在对方那里。'}</p>
      </div>
    )
  }
  return <ConcernView concern={concern} back={back} />
}

function ConcernView({ concern, back }: { concern: Concern; back: React.ReactNode }) {
  const en = useLang() === 'en'
  const { user } = useAuth()
  const me: Person | undefined = user ? { id: user.id, name: user.display_name || user.username } : undefined
  const { paper } = concern
  const standing = STANDINGS[concern.standing]
  const evidence = (en && concern.evidenceEn) || concern.evidence
  const authorReplies = concern.responses.filter((response) => response.role === 'author')
  const readerReplies = concern.responses.filter((response) => response.role === 'reader')
  const facts: [string, string][] = [
    [en ? 'Field' : '领域', say(paper.field, en)], [en ? 'Journal' : '期刊', `${say(paper.journal, en)}${paper.year ? ` · ${paper.year}` : ''}`],
    ['DOI', paper.doi], [en ? 'Authors' : '作者', say(paper.authors, en)], [en ? 'Institution' : '机构', say(paper.institution, en)],
  ]

  return (
    <article className="concern" data-i18n-skip>
      <Masthead className="page-board concern-board" placeRow={false} back={back}>
        <p className="concern-about">{en ? 'A concern about' : '针对这篇论文'}</p>
        <h1 lang="en">{paper.title}</h1>
        <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      </Masthead>

      <div className="concern-grid">
        <div className="concern-main">
          <section aria-labelledby="observation">
            <p className="concern-origin">
              {concern.origin === 'original' ? (en ? 'First-hand observation' : '原始观察') : en ? 'From an earlier report' : '转述已有报道'}
              {' · '}{say(concern.authorName, en)} · <time dateTime={concern.at}>{formatDay(concern.at, en)}</time>
            </p>
            <h2 id="observation">{(en && concern.headlineEn) || concern.headline}</h2>
            <p className="observation">{(en && concern.observationEn) || concern.observation}</p>
            {concern.reportSource && <p className="report-source"><b>{en ? 'Reported by' : '最早见于'}</b> {say(concern.reportSource, en)}</p>}
            {concern.corrections.map((item) => (
              <div className="correction" key={item.id}>
                <p><b>{en ? 'Corrected' : '已更正'}</b> · {say(item.by, en)} · <time dateTime={item.at}>{formatDay(item.at, en)}</time></p>
                <dl>
                  <div><dt>{en ? 'It first said' : '原先写的是'}</dt><dd><del>{say(item.before, en)}</del></dd></div>
                  <div><dt>{en ? 'It now says' : '现在写的是'}</dt><dd><ins>{say(item.after, en)}</ins></dd></div>
                  <div><dt>{en ? 'Why' : '原因'}</dt><dd>{say(item.reason, en)}</dd></div>
                </dl>
              </div>
            ))}
          </section>

          <section aria-labelledby="evidence">
            <h2 id="evidence">{en ? 'Evidence you can check' : '可以自己核对的证据'}</h2>
            <p className="where"><b>{en ? 'Where' : '位置'}</b> {(en && concern.whereEn) || concern.where}</p>
            {concern.figure === 'moss' && <MossFigure />}
            <ol>{evidence.map((item) => <li key={item}>{item}</li>)}</ol>
          </section>

          <ReaderRecord key={`${concern.id}:${me?.id}`} concern={concern} me={me} />

          <section aria-labelledby="author-response">
            <h2 id="author-response">{en ? 'The paper’s authors' : '论文作者的回应'}</h2>
            {authorReplies.length === 0
              ? <p className="none-yet">{en ? 'No response yet. The authors can answer here at any time.' : '还没有回应。作者随时可以在这里答复。'}</p>
              : authorReplies.map((reply) => <Reply key={reply.id} name={say(reply.name, en)} at={reply.at} body={say(reply.body, en)} mark={en ? 'Author of the paper' : '论文作者'} />)}
            {readerReplies.length > 0 && (
              <>
                <h3>{en ? 'Added by readers' : '读者补充'}</h3>
                {readerReplies.map((reply) => <Reply key={reply.id} name={say(reply.name, en)} at={reply.at} body={say(reply.body, en)} />)}
              </>
            )}
            <RespondForm key={`${concern.id}:${me?.id}`} concern={concern} me={me} />
          </section>
        </div>

        <aside>
          <section className="standing-card" data-standing={concern.standing}>
            <h2>{en ? 'Where this stands' : '这件事现在是'}</h2>
            <p className="standing" data-standing={concern.standing}>{en ? standing.en : standing.zh}</p>
            <p>{en ? standing.enMeans : standing.zhMeans}</p>
            {concern.standingSource && <p><b>{en ? 'Source' : '依据'}</b> {say(concern.standingSource, en)}</p>}
            <p className="fine">{en ? 'An editor changes this, with a source. Reader checks do not.' : '只有编辑能依据来源改动它。读者的核实不会改变它。'}</p>
          </section>
          <section aria-labelledby="history">
            <h2 id="history">{en ? 'What happened, in order' : '经过'}</h2>
            <ol className="history">
              {historyOf(concern).map((item, index) => (
                <li key={index} data-kind={item.kind}><time dateTime={item.at}>{formatDay(item.at, en)}</time>{say(item.who, en)} {en ? EVENTS[item.kind].en : EVENTS[item.kind].zh}</li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      <SampleNote
        zh="论文、人物和机构全是虚构。你在这里的操作只记在这个浏览器里，不会发给任何人。"
        en="The paper, people and institutions are fictional. What you record stays in this browser and is sent to nobody."
        onReset={user ? inquiryStore.reset : undefined}
      />
    </article>
  )
}

function Reply({ name, at, body, mark }: { name: string; at: string; body: string; mark?: string }) {
  const en = useLang() === 'en'
  return (
    <div className="reply" data-author={mark ? '' : undefined}>
      <p><b>{name}</b>{mark && <span>{mark}</span>}<time dateTime={at}>{formatDay(at, en)}</time></p>
      <p>{body}</p>
    </div>
  )
}

/** What readers have recorded, and the two separate things a reader can do. */
function ReaderRecord({ concern, me }: { concern: Concern; me?: Person }) {
  const en = useLang() === 'en'
  const [form, setForm] = useState<'check' | 'report' | 'correct' | null>(null)
  const signal = signalOf(concern, me?.id)
  const open = concern.falseReports.filter((report) => report.outcome === 'open')
  const settled = concern.falseReports.filter((report) => report.outcome !== 'open')
  const { user } = useAuth()
  const editor = canEdit({ isAuthenticated: Boolean(user), isAdmin: Boolean(user?.is_admin), roles: user?.roles ?? [] })
  const outcomeOf = (report: FalseReport) =>
    report.outcome === 'open' ? (en ? 'waiting for review' : '等待复核')
      : report.outcome === 'declined' ? (en ? 'reviewed: the concern stands' : '编辑已复核：质疑无误')
        : concern.corrections.some((item) => item.reportId === report.id) ? (en ? 'led to the correction above' : '已据此更正')
          : en ? 'upheld by an editor, waiting for a correction' : '编辑认为成立，等待更正'
  const here = `/inquiry/${concern.id}`
  const confirmSave = (saved: boolean, message?: string) => {
    if (!saved) toast.error(saveProblem(inquiryStore, en))
    else if (message) toast.success(message)
  }

  return (
    <section className="reader-record" aria-labelledby="readers">
      <h2 id="readers">{en ? 'What readers recorded' : '读者的核对记录'}</h2>
      <div className="record-counts">
        <p><b>{concern.checks.length}</b>{en ? 'verified it: they opened the source and saw the same thing' : '位读者已核实：打开原文，看到了同样的问题'}</p>
        <p><b>{open.length}</b>{en ? 'report it as false, waiting for review' : '位读者认为质疑不实，等待复核'}</p>
      </div>
      <p className="means">{en
        ? 'A check confirms an observation. It is not a finding about the authors, and no number of checks turns it into one.'
        : '“已核实”确认的是观察本身，不是对作者的认定；核实的人再多，也不会变成认定。'}</p>

      {concern.checks.length > 0 && (
        <ul className="checks">
          {concern.checks.map((check) => <li key={check.userId}><Check className="h-4 w-4" aria-hidden="true" /><span><b>{say(check.name, en)}</b> {say(check.note, en) || (en ? 'Checked the source.' : '核对了原文。')}</span><time dateTime={check.at}>{formatDay(check.at, en)}</time></li>)}
        </ul>
      )}
      {[...open, ...settled].map((report) => (
        <div className="false-report" key={report.id} data-outcome={report.outcome}>
          <p><Flag className="h-4 w-4" aria-hidden="true" /><b>{say(report.name, en)}</b>{en ? ' reported an error in the concern' : ' 指出质疑有误'} · {outcomeOf(report)}</p>
          <p>{say(report.reason, en)}{en ? '. ' : '。'}{say(report.evidence, en)}</p>
          {me && editor && maySettle(concern, report, me.id) && (
            <div className="settle" role="group" aria-label={en ? 'Review this report' : '复核这条举报'}>
              <button type="button" onClick={() => confirmSave(settleReport(concern.id, report.id, me, 'accepted'))}>{en ? 'Uphold: the concern needs correcting' : '成立，质疑需要更正'}</button>
              <button type="button" onClick={() => confirmSave(settleReport(concern.id, report.id, me, 'declined'))}>{en ? 'Decline: the concern stands' : '不成立，质疑无误'}</button>
            </div>
          )}
        </div>
      ))}

      {!me ? (
        <div className="record-actions">
          <Link to="/login" search={{ redirect: here }} className="act-solid">{en ? 'Sign in to record a check' : '登录后记录核对'}</Link>
          <p className="fine">{en ? 'Anyone can read this page. Recording needs an account, one record each.' : '谁都可以读这一页。记录需要账号，每人一次。'}</p>
        </div>
      ) : signal === 'own' ? (
        <div className="record-actions">
          <button type="button" onClick={() => setForm(form === 'correct' ? null : 'correct')} aria-expanded={form === 'correct'}><PencilLine className="h-4 w-4" aria-hidden="true" />{en ? 'Correct the wording' : '更正表述'}</button>
          <p className="fine">{en ? 'This is your concern, so you cannot verify or report it yourself. The earlier wording stays visible after a correction.' : '这是你提出的质疑，所以不能自己核实或举报。更正后，原先的表述仍然可见。'}</p>
        </div>
      ) : signal === 'checked' ? (
        <div className="record-actions">
          <p className="recorded" role="status"><Check className="h-4 w-4" aria-hidden="true" />{en ? 'You verified this.' : '你已核实。'}</p>
          <button type="button" onClick={() => confirmSave(withdrawCheck(concern.id, me), en ? 'Your check is withdrawn' : '已撤回你的核实')}>{en ? 'Withdraw' : '撤回'}</button>
        </div>
      ) : signal === 'reported' ? (
        <div className="record-actions">
          <p className="recorded" role="status"><Flag className="h-4 w-4" aria-hidden="true" />{en ? 'You reported this as false. An editor will look at your evidence.' : '你已举报质疑不实，编辑会看你的证据。'}</p>
          <button type="button" onClick={() => confirmSave(withdrawReport(concern.id, me), en ? 'Your report is withdrawn' : '已撤回你的举报')}>{en ? 'Withdraw' : '撤回'}</button>
        </div>
      ) : (
        <div className="record-actions">
          <button type="button" className="act-solid" aria-expanded={form === 'check'} onClick={() => setForm(form === 'check' ? null : 'check')}><Check className="h-4 w-4" aria-hidden="true" />{en ? 'I verified this' : '已核实'}</button>
          <button type="button" aria-expanded={form === 'report'} onClick={() => setForm(form === 'report' ? null : 'report')}><Flag className="h-4 w-4" aria-hidden="true" />{en ? 'Report as false' : '虚假举报'}</button>
        </div>
      )}
      {me && form && signal !== 'checked' && signal !== 'reported' && <RecordForm key={form} kind={form} concern={concern} me={me} onDone={() => setForm(null)} />}
    </section>
  )
}

function RecordForm({ kind, concern, me, onDone }: { kind: 'check' | 'report' | 'correct'; concern: Concern; me: Person; onDone: () => void }) {
  const en = useLang() === 'en'
  const id = useId()
  const [first, setFirst] = useState(kind === 'correct' ? concern.observation : '')
  const [second, setSecond] = useState('')
  const [error, setError] = useState('')
  const words = {
    check: {
      intro: en ? 'Adds you to the readers who saw the same thing in the source. Your name and note are shown.' : '把你加入“看到同样问题”的读者。你的名字和备注会公开显示。',
      first: en ? 'What did you check? (optional)' : '你核对了什么？（选填）', second: '', go: en ? 'Record my check' : '记录核实', done: en ? 'Your check is recorded' : '已记录你的核实',
    },
    report: {
      intro: en ? 'Tells editors that the concern itself is wrong. It is shown as “waiting for review” and does not hide the concern.' : '告诉编辑这条质疑本身有误。页面会显示“等待复核”，质疑不会因此隐藏。',
      first: en ? 'What is wrong in the concern?' : '质疑里哪里不对？', second: en ? 'What in the source shows that?' : '原文里什么能说明？', go: en ? 'Send the report' : '提交举报', done: en ? 'Your report is recorded' : '已记录你的举报',
    },
    correct: {
      intro: en ? 'The new wording replaces the text above. The old one stays beside it with your reason.' : '新的表述会替换上面的文字，旧的连同原因一起保留。',
      first: en ? 'Corrected wording' : '更正后的表述', second: en ? 'Why it changed' : '为什么改', go: en ? 'Publish the correction' : '发布更正', done: en ? 'The correction is published' : '更正已发布',
    },
  }[kind]
  return (
    <form className="record-form" onSubmit={(event) => {
      event.preventDefault()
      if (kind !== 'check' && (first.trim().length < 6 || second.trim().length < 6)) {
        setError(en ? 'Fill in both fields, at least a few words each.' : '两项都要写，至少几个字。')
        return
      }
      const saved = kind === 'check' ? recordCheck(concern.id, me, first.trim())
        : kind === 'report' ? reportFalse(concern.id, me, first.trim(), second.trim())
          : correct(concern.id, me, first.trim(), second.trim())
      if (!saved) { setError(saveProblem(inquiryStore, en)); return }
      toast.success(words.done)
      onDone()
    }}>
      <p>{words.intro}</p>
      <label htmlFor={`${id}-a`}>{words.first}</label>
      <textarea id={`${id}-a`} rows={kind === 'check' ? 2 : 3} maxLength={600} value={first} onChange={(event) => { setFirst(event.target.value); setError('') }} placeholder={kind === 'check' ? (en ? 'For example: page 6, the figure and its caption' : '例如：第 6 页的图和图注') : undefined} />
      {words.second && (
        <>
          <label htmlFor={`${id}-b`}>{words.second}</label>
          <textarea id={`${id}-b`} rows={3} maxLength={600} value={second} onChange={(event) => { setSecond(event.target.value); setError('') }} />
        </>
      )}
      {error && <p role="alert" className="form-error">{error}</p>}
      <p className="record-actions"><button type="submit" className="act-solid">{words.go}</button><button type="button" onClick={onDone}>{en ? 'Cancel' : '取消'}</button></p>
    </form>
  )
}

function RespondForm({ concern, me }: { concern: Concern; me?: Person }) {
  const en = useLang() === 'en'
  const id = useId()
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState<'reader' | 'author'>('reader')
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  if (!me) return null
  if (!open) return <p className="record-actions"><button type="button" onClick={() => setOpen(true)}>{en ? 'Respond or add evidence' : '回应或补充证据'}</button></p>
  return (
    <form className="record-form" onSubmit={(event) => {
      event.preventDefault()
      if (body.trim().length < 10) { setError(en ? 'Write at least ten characters.' : '至少写 10 个字。'); return }
      const saved = addResponse(concern.id, role === 'author' ? { ...me, name: en ? `${me.name} (identity not checked)` : `${me.name}（身份未核验）` } : me, role, body.trim())
      if (!saved) { setError(saveProblem(inquiryStore, en)); return }
      toast.success(en ? 'Your response is published' : '回应已发布')
      setOpen(false)
      setBody('')
    }}>
      <fieldset>
        <legend>{en ? 'You are writing as' : '你的身份'}</legend>
        <label><input type="radio" name={`${id}-role`} checked={role === 'reader'} onChange={() => setRole('reader')} />{en ? 'A reader' : '读者'}</label>
        <label><input type="radio" name={`${id}-role`} checked={role === 'author'} onChange={() => setRole('author')} />{en ? 'An author of the paper (to be checked by an editor)' : '论文作者（需编辑核验）'}</label>
      </fieldset>
      <label htmlFor={`${id}-body`}>{en ? 'Response' : '回应'}</label>
      <textarea id={`${id}-body`} rows={4} maxLength={2000} value={body} onChange={(event) => { setBody(event.target.value); setError('') }} />
      {error && <p role="alert" className="form-error">{error}</p>}
      <p className="record-actions"><button type="submit" className="act-solid">{en ? 'Publish the response' : '发布回应'}</button><button type="button" onClick={() => setOpen(false)}>{en ? 'Cancel' : '取消'}</button></p>
    </form>
  )
}
