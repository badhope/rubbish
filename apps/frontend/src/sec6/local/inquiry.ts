import * as v from 'valibot'
import { createLocalStore, newId } from './store'

/**
 * MISSING API: structured concerns about a paper.
 *
 * 1.81.28 has /academic-claims: a verification article (facts, evidence, inference, open questions) with
 * responses and a revision log. It has no paper record, no reader checks and no report on the concern
 * itself. Production needs: the paper's identity (field, journal, title, DOI, authors, institution), the
 * standing below, one check or one report per account, corrections that keep the earlier wording, and
 * editor review of reports. Reading can be as open as a published work is.
 *
 * Every paper, person and institution here is fictional. DOIs use 10.5555, the prefix reserved for examples.
 */

/** What kind of matter this is. Reader checks never change it; an editor does, with a source. */
const standingSchema = v.picklist(['disagreement', 'unverified', 'investigation', 'finding', 'retraction'])
export type Standing = v.InferOutput<typeof standingSchema>

export const STANDINGS: Record<Standing, { zh: string; en: string; zhMeans: string; enMeans: string }> = {
  disagreement: {
    zh: '学术分歧', en: 'Scholarly disagreement',
    zhMeans: '对方法、统计或解释有不同看法。没有人指称造假。',
    enMeans: 'People differ on methods, statistics or interpretation. Nobody alleges fabrication.',
  },
  unverified: {
    zh: '未经证实的质疑', en: 'Unverified concern',
    zhMeans: '有人指出了一个可以核对的问题，还没有结论。',
    enMeans: 'Someone points to a problem that can be checked. There is no conclusion yet.',
  },
  investigation: {
    zh: '正在调查', en: 'Under investigation',
    zhMeans: '期刊或机构已公开表示正在处理。结果没有出来。',
    enMeans: 'A journal or institution has said publicly that it is looking into this. No result yet.',
  },
  finding: {
    zh: '机构已认定学术不端', en: 'Misconduct found by an institution',
    zhMeans: '有权处理的机构公布了正式认定，页面附有原文。',
    enMeans: 'The responsible institution has published a formal finding, linked here.',
  },
  retraction: {
    zh: '撤稿，与不端无关', en: 'Retracted, not for misconduct',
    zhMeans: '论文因诚实的错误等原因撤回，不涉及学术不端。',
    enMeans: 'The paper was withdrawn for an honest error or similar. No misconduct is involved.',
  },
}

/** What a person wrote is one string and is never translated. The prepared examples carry both languages. */
const text = v.union([v.string(), v.object({ zh: v.string(), en: v.string() })])
export type Text = v.InferOutput<typeof text>
export const say = (text: Text, en: boolean) => (typeof text === 'string' ? text : en ? text.en : text.zh)
/** Every wording of a text, for searching. */
export const wordings = (text: Text) => (typeof text === 'string' ? text : `${text.zh} ${text.en}`)

const paper = v.object({
  field: text, journal: text, title: v.string(), doi: v.string(),
  authors: text, institution: text, year: v.number(),
})
const check = v.object({ userId: v.number(), name: text, at: v.string(), note: text })
const report = v.object({
  id: v.string(), userId: v.number(), name: text, at: v.string(),
  reason: text, evidence: text, outcome: v.picklist(['open', 'accepted', 'declined']),
})
const response = v.object({ id: v.string(), name: text, role: v.picklist(['author', 'reader']), at: v.string(), body: text })
/** The wording before a correction stays readable next to the wording after it. */
const correction = v.object({
  id: v.string(), at: v.string(), by: text, before: text, after: text, reason: text, reportId: v.optional(v.string()),
})
const concernSchema = v.object({
  id: v.string(),
  paper,
  /** First-hand observation, or a pointer to a report made elsewhere. */
  origin: v.picklist(['original', 'reported']),
  reportSource: v.optional(text),
  standing: standingSchema,
  /** Where the standing comes from, when it is more than a reader's concern. */
  standingSource: v.optional(text),
  headline: v.string(),
  headlineEn: v.optional(v.string()),
  /** The observation as it reads now. */
  observation: v.string(),
  observationEn: v.optional(v.string()),
  where: v.string(),
  whereEn: v.optional(v.string()),
  evidence: v.array(v.string()),
  evidenceEn: v.optional(v.array(v.string())),
  figure: v.optional(v.literal('moss')),
  authorId: v.number(),
  authorName: text,
  at: v.string(),
  checks: v.array(check),
  falseReports: v.array(report),
  responses: v.array(response),
  corrections: v.array(correction),
})
const inquirySchema = v.array(concernSchema)
export type Paper = v.InferOutput<typeof paper>
export type Check = v.InferOutput<typeof check>
export type FalseReport = v.InferOutput<typeof report>
export type Response = v.InferOutput<typeof response>
export type Correction = v.InferOutput<typeof correction>
export type Concern = v.InferOutput<typeof concernSchema>

const at = (day: number, hour = 9) => new Date(Date.UTC(2026, 11, day, hour)).toISOString()

const SEED: Concern[] = [
  {
    id: 'moss-figure-2',
    paper: {
      field: { zh: '植物科学', en: 'Plant science' }, journal: { zh: 'Journal of Imaginary Botany（虚构）', en: 'Journal of Imaginary Botany (fictional)' }, title: 'Tilted light and the fourteen-day growth of roof moss', doi: '10.5555/sec6.demo.0142',
      authors: { zh: 'M. Aldermoor, S. Quill, T. Wen（虚构）', en: 'M. Aldermoor, S. Quill, T. Wen (fictional)' }, institution: { zh: 'Harrowgate Institute of Small Plants（虚构）', en: 'Harrowgate Institute of Small Plants (fictional)' }, year: 2026,
    },
    origin: 'original', standing: 'unverified',
    headline: '图 2 的图注写 C 组第 14 天长到 12 毫米，图里只有 8 毫米',
    headlineEn: 'The caption of Figure 2 says group C reached 12 mm on day 14; the figure shows 8 mm',
    observation: '图 2 的图注写着“第 14 天 C 组平均 12 mm”。图中 C 组在第 14 天的点落在 8 mm，正文第 5 页写的也是 8 mm。图和正文一致，只有图注不同。',
    observationEn: 'The caption of Figure 2 reads “group C averaged 12 mm on day 14”. In the figure, group C sits at 8 mm on day 14, and page 5 of the text also says 8 mm. Figure and text agree; only the caption differs.',
    where: '第 6 页，图 2 及图注', whereEn: 'Page 6, Figure 2 and its caption',
    evidence: ['图 2：C 组第 14 天的数据点在 8 mm。', '图 2 图注：“第 14 天 C 组平均 12 mm”。', '正文第 5 页第 2 段：“C 组在第 14 天平均 8 mm（n = 20）”。'],
    evidenceEn: ['Figure 2: the point for group C on day 14 is at 8 mm.', 'Caption of Figure 2: “group C averaged 12 mm on day 14”.', 'Text, page 5, paragraph 2: “group C averaged 8 mm on day 14 (n = 20)”.'],
    figure: 'moss', authorId: -1, authorName: { zh: '示例读者 · 青苔', en: 'Example reader · Moss' }, at: at(15),
    checks: [{ userId: -2, name: { zh: '示例读者 · 量尺', en: 'Example reader · Ruler' }, at: at(16, 13), note: { zh: '对照了第 6 页的图和图注，看到同样的差别。', en: 'Compared the figure and its caption on page 6 and saw the same difference.' } }],
    falseReports: [{
      id: 'fr-moss', userId: -3, name: { zh: '示例读者 · 校对', en: 'Example reader · Proof' }, at: at(17, 8), reason: { zh: '质疑里有一处与论文不符', en: 'One statement in the concern does not match the paper' },
      evidence: { zh: '质疑原先写“正文也是 12 mm”。正文第 5 页写的是 8 mm，和图一致。', en: 'The concern first said “the text also gives 12 mm”. Page 5 of the text gives 8 mm, like the figure.' }, outcome: 'accepted',
    }],
    corrections: [{
      id: 'co-moss', at: at(17, 15), by: { zh: '示例读者 · 青苔', en: 'Example reader · Moss' }, reportId: 'fr-moss',
      before: { zh: '图 2 的图注和正文都写 C 组第 14 天平均 12 mm，图中却只有 8 mm。', en: 'The caption of Figure 2 and the text both give 12 mm for group C on day 14, but the figure shows only 8 mm.' }, after: { zh: '图 2 的图注写 12 mm；图和正文都是 8 mm，只有图注不同。', en: 'The caption of Figure 2 gives 12 mm; the figure and the text both give 8 mm. Only the caption differs.' },
      reason: { zh: '读者指出正文第 5 页写的是 8 mm。我把图注的数字误记成了正文的数字。', en: 'A reader pointed out that page 5 of the text gives 8 mm. I had taken the caption’s number for the text’s.' },
    }],
    responses: [{
      id: 're-moss', name: { zh: 'M. Aldermoor（虚构作者）', en: 'M. Aldermoor (fictional author)' }, role: 'author', at: at(19, 10),
      body: { zh: '感谢指出。图注里的 12 mm 是第 21 天的平均值，排版时放错了位置；第 14 天是 8 mm，图和正文无误，结论不变。我们已向期刊提交更正。', en: 'Thank you for pointing this out. The 12 mm in the caption is the average for day 21 and was misplaced in typesetting. Day 14 is 8 mm; the figure and the text are right and the conclusion stands. We have sent the journal a correction.' },
    }],
  },
  {
    id: 'queue-variance',
    paper: { field: { zh: '运筹学', en: 'Operations research' }, journal: { zh: 'Annals of Waiting（虚构）', en: 'Annals of Waiting (fictional)' }, title: 'Why the other line moves faster: a two-server account', doi: '10.5555/sec6.demo.0087', authors: { zh: 'P. Lindqvist, A. Moreau（虚构）', en: 'P. Lindqvist, A. Moreau (fictional)' }, institution: { zh: 'University of East Ferry（虚构）', en: 'University of East Ferry (fictional)' }, year: 2025 },
    origin: 'original', standing: 'disagreement',
    headline: '服务时间的分布假设，会不会改变“另一队更快”的结论', headlineEn: 'Would a different service-time distribution change the conclusion that the other line is faster?',
    observation: '论文假设服务时间服从指数分布。真实柜台的服务时间通常更集中；换成对数正态分布后，效应大小可能减半。这是建模选择上的分歧，不是数据问题。',
    observationEn: 'The paper assumes exponential service times. Real counters usually vary less; with a log-normal distribution the effect may halve. This is a disagreement about a modelling choice, not about the data.',
    where: '第 3 节，模型假设', whereEn: 'Section 3, model assumptions', evidence: ['第 3 节公式 4 的分布假设。', '附录 B 没有给出其他分布下的结果。'], evidenceEn: ['The distribution assumed in Section 3, equation 4.', 'Appendix B reports no results under other distributions.'],
    authorId: -4, authorName: { zh: '示例读者 · 排队的人', en: 'Example reader · In line' }, at: at(20), checks: [], falseReports: [], corrections: [], responses: [],
  },
  {
    id: 'cell-images',
    paper: { field: { zh: '细胞生物学', en: 'Cell biology' }, journal: { zh: 'Cells & Fables（虚构）', en: 'Cells & Fables (fictional)' }, title: 'Calm cells: a marker study', doi: '10.5555/sec6.demo.0219', authors: { zh: 'R. Oakes et al.（虚构）', en: 'R. Oakes et al. (fictional)' }, institution: { zh: 'Northmere Medical School（虚构）', en: 'Northmere Medical School (fictional)' }, year: 2024 },
    origin: 'reported', reportSource: { zh: 'Cells & Fables 编辑部公告，2026-12-10（虚构）', en: 'Notice from the editors of Cells & Fables, 10 December 2026 (fictional)' }, standing: 'investigation', standingSource: { zh: 'Cells & Fables 编辑部公告，2026-12-10（虚构）', en: 'Notice from the editors of Cells & Fables, 10 December 2026 (fictional)' },
    headline: '期刊公告：正在核对图 1 与图 4 的图像来源', headlineEn: 'Journal notice: the sources of the images in Figures 1 and 4 are being checked',
    observation: '期刊 12 月 10 日公告称，收到读者来信后正在向作者索取原始图像。公告没有给出结论。', observationEn: 'On 10 December the journal said that, following readers’ letters, it is asking the authors for the original images. The notice gives no conclusion.',
    where: '图 1、图 4', whereEn: 'Figures 1 and 4', evidence: ['期刊公告原文（虚构）。'], evidenceEn: ['The journal’s notice (fictional).'],
    authorId: -5, authorName: { zh: '示例读者 · 转述', en: 'Example reader · Relay' }, at: at(12), checks: [], falseReports: [], corrections: [], responses: [],
  },
  {
    id: 'tide-tables',
    paper: { field: { zh: '地球科学', en: 'Earth science' }, journal: { zh: 'Coastal Letters（虚构）', en: 'Coastal Letters (fictional)' }, title: 'Forty years of tides at a harbour that moved', doi: '10.5555/sec6.demo.0031', authors: { zh: 'I. Fenn, D. Castellan（虚构）', en: 'I. Fenn, D. Castellan (fictional)' }, institution: { zh: 'Port Sable Observatory（虚构）', en: 'Port Sable Observatory (fictional)' }, year: 2023 },
    origin: 'reported', reportSource: { zh: 'Coastal Letters 撤稿公告，2026-11-28（虚构）', en: 'Retraction notice in Coastal Letters, 28 November 2026 (fictional)' }, standing: 'retraction', standingSource: { zh: 'Coastal Letters 撤稿公告，2026-11-28（虚构）', en: 'Retraction notice in Coastal Letters, 28 November 2026 (fictional)' },
    headline: '作者主动撤稿：验潮站 1998 年搬过一次，早期数据的基准不同', headlineEn: 'Withdrawn by its authors: the tide gauge moved in 1998, so the early data used another datum',
    observation: '作者发现 1998 年前的数据没有换算基准，主动要求撤稿。公告写明这是诚实的错误，换算后的数据集已重新公开。', observationEn: 'The authors found that data before 1998 had not been converted to the new datum and asked for the retraction themselves. The notice calls it an honest error; the converted dataset is public.',
    where: '全文', whereEn: 'Whole paper', evidence: ['撤稿公告原文（虚构）。'], evidenceEn: ['The retraction notice (fictional).'],
    authorId: -5, authorName: { zh: '示例读者 · 转述', en: 'Example reader · Relay' }, at: at(1), checks: [], falseReports: [], corrections: [], responses: [],
  },
]

export const inquiryStore = createLocalStore<Concern[]>('sec6.example.inquiry.v1', () => SEED, (data) => v.is(inquirySchema, data))

const update = (id: string, change: (concern: Concern) => Concern) =>
  inquiryStore.set((all) => all.map((item) => (item.id === id ? change(item) : item)))

export interface Person { id: number; name: string }

/** What a signed-in reader has already recorded here. One account, one signal. */
export function signalOf(concern: Concern, userId: number | undefined): 'checked' | 'reported' | 'own' | null {
  if (userId === undefined) return null
  if (concern.authorId === userId) return 'own'
  if (concern.checks.some((check) => check.userId === userId)) return 'checked'
  if (concern.falseReports.some((report) => report.userId === userId && report.outcome === 'open')) return 'reported'
  return null
}

export function recordCheck(id: string, who: Person, note: string) {
  return update(id, (c) => (signalOf(c, who.id) ? c : { ...c, checks: [...c.checks, { userId: who.id, name: who.name, at: new Date().toISOString(), note }] }))
}
export function withdrawCheck(id: string, who: Person) {
  return update(id, (c) => ({ ...c, checks: c.checks.filter((check) => check.userId !== who.id) }))
}
export function reportFalse(id: string, who: Person, reason: string, evidence: string) {
  return update(id, (c) => (signalOf(c, who.id) ? c : { ...c, falseReports: [...c.falseReports, { id: newId('fr'), userId: who.id, name: who.name, at: new Date().toISOString(), reason, evidence, outcome: 'open' }] }))
}
export function withdrawReport(id: string, who: Person) {
  return update(id, (c) => ({ ...c, falseReports: c.falseReports.filter((report) => !(report.userId === who.id && report.outcome === 'open')) }))
}
export function addResponse(id: string, who: Person, role: Response['role'], body: string) {
  return update(id, (c) => ({ ...c, responses: [...c.responses, { id: newId('re'), name: who.name, role, at: new Date().toISOString(), body }] }))
}
/** An editor settles a report. Neither the reporter nor the person who raised the concern can do it. */
export const maySettle = (c: Concern, report: FalseReport, userId: number) => report.outcome === 'open' && c.authorId !== userId && report.userId !== userId
export function settleReport(id: string, reportId: string, who: Person, outcome: 'accepted' | 'declined') {
  return update(id, (c) => ({ ...c, falseReports: c.falseReports.map((report) => (report.id === reportId && maySettle(c, report, who.id) ? { ...report, outcome } : report)) }))
}
/** Upheld by an editor and not yet answered with a correction. */
const unanswered = (c: Concern) => c.falseReports.find((report) => report.outcome === 'accepted' && !c.corrections.some((item) => item.reportId === report.id))

/** Only the person who raised the concern corrects it. The earlier wording is kept, and open reports stay open: an editor settles those. */
export function correct(id: string, who: Person, after: string, reason: string) {
  return update(id, (c) => c.authorId !== who.id ? c : ({
    ...c, observation: after, observationEn: undefined,
    corrections: [...c.corrections, { id: newId('co'), at: new Date().toISOString(), by: who.name, before: c.observation, after, reason, reportId: unanswered(c)?.id }],
  }))
}
export function publishConcern(concern: Omit<Concern, 'id' | 'at' | 'checks' | 'falseReports' | 'responses' | 'corrections'>): string | null {
  const id = newId('concern')
  const ok = inquiryStore.set((all) => [{ ...concern, id, at: new Date().toISOString(), checks: [], falseReports: [], responses: [], corrections: [] }, ...all])
  return ok ? id : null
}

/** 10.xxxx/…, with or without a resolver in front. Returns the bare DOI, or null. */
export function cleanDoi(value: string): string | null {
  const bare = value.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '')
  return /^10\.\d{4,9}\/\S+$/.test(bare) ? bare : null
}

export interface HistoryItem { at: string; kind: 'raised' | 'checked' | 'reported' | 'corrected' | 'responded'; who: Text }
export function historyOf(c: Concern): HistoryItem[] {
  const items: HistoryItem[] = [
    { at: c.at, kind: 'raised', who: c.authorName },
    ...c.checks.map((x) => ({ at: x.at, kind: 'checked' as const, who: x.name })),
    ...c.falseReports.map((x) => ({ at: x.at, kind: 'reported' as const, who: x.name })),
    ...c.corrections.map((x) => ({ at: x.at, kind: 'corrected' as const, who: x.by })),
    ...c.responses.map((x) => ({ at: x.at, kind: 'responded' as const, who: x.name })),
  ]
  return items.sort((a, b) => a.at.localeCompare(b.at))
}
