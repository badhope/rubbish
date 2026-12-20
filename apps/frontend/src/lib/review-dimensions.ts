/** Rubbish 五维学术 / 六维荒诞评分与历史报告维度的统一展示口径。 */

export const REVIEW_DIMENSION_LABELS: Record<string, string> = {
  question: '主题与问题',
  argument: '结构与逻辑',
  method: '材料与写法',
  evidence: '表达与完成度',
  integrity: '规范与诚信',
  absurdity: '荒诞度',
  concept: '荒诞设定与原创',
  coherence: '内部自洽',
  execution: '一本正经的执行',
  material: '材料与梗的可核查',
  voice: '文风与节奏',
  problem: '问题价值',
  novelty: '创新与定位',
  presentation: '表达清晰度',
  // 历史数据兜底：老报告里存的旧四维 key 仍能显示中文
  originality: '原创性（旧）',
  methodology: '方法学（旧）',
  clarity: '清晰度（旧）',
  significance: '重要性（旧）',
}

export type ReviewDimensionView = {
  score?: number
  reason?: string
  evidence?: string
  /** 逐维修改意见：证据右侧独立填写，作者可见。 */
  suggestion?: string
}

/** 兼容 v5 结构（scores.dimensions）与旧报告（scores 直接是数字）。 */
function viewOf(raw: unknown): ReviewDimensionView {
  if (typeof raw === 'number' && Number.isFinite(raw)) return { score: raw }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const r = raw as Record<string, unknown>
  const score =
    typeof r.score === 'number' && Number.isFinite(r.score)
      ? r.score
      : typeof r.score === 'string' && r.score.trim() && Number.isFinite(Number(r.score))
        ? Number(r.score)
        : undefined
  return {
    score,
    reason: typeof r.reason === 'string' ? r.reason : undefined,
    evidence: typeof r.evidence === 'string' ? r.evidence : undefined,
    suggestion: typeof r.suggestion === 'string' ? r.suggestion : undefined,
  }
}

/** 兼容 v5 结构（scores.dimensions）、旧报告（scores 直接是数字）与脏数据。 */
export function reviewDimensionEntries(
  scores: unknown,
): [string, ReviewDimensionView][] {
  let source = scores
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source)
    } catch {
      source = null
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return []
  const record = source as Record<string, unknown>
  const dims = record.dimensions
  if (dims && typeof dims === 'object' && !Array.isArray(dims)) {
    return Object.entries(dims as Record<string, unknown>).map(([key, value]) => [key, viewOf(value)])
  }
  return Object.entries(record)
    .filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
    .map(([key, value]) => [key, { score: value as number }])
}
