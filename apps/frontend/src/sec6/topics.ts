import { unitOfWork, type ClassifiableWork } from '@/lib/departments'
import { sectionOfWork, type StorySection } from './membership'

/**
 * Readers see six sections. The eighteen units of the former departments are topics inside them.
 *
 * A work keeps the unit the site already gives it (lib/departments.ts), and the section it appears in is decided
 * separately (membership.ts). So a topic can live in more than one section: work on AI is in Advances when it is
 * research and in Rubbish when it is not. Giving each topic to one section only would put 181 of Rubbish's 215
 * works under a single topic.
 *
 * MISSING API: a topic an editor can set. Until then the unit rules match words, and an editor will disagree with some.
 */
export interface Topic {
  /** In the address: /advances?topic=nonhuman */
  slug: string
  /** The unit's own name, unchanged. */
  zh: string
  en: string
  aboutZh: string
  aboutEn: string
}

export const TOPICS: readonly Topic[] = [
  { slug: 'unknown', zh: '未知事物研究中心', en: 'Centre for Unknown Things', aboutZh: '物理、化学、生物、医学与数学', aboutEn: 'Physics, chemistry, biology, medicine and mathematics' },
  { slug: 'off-world', zh: '地外事务研究部', en: 'Off-World Affairs', aboutZh: '宇宙、星球与天文', aboutEn: 'Space, planets and astronomy' },
  { slug: 'nonhuman', zh: '非人类智能研究所', en: 'Institute of Nonhuman Intelligence', aboutZh: '人工智能、算法与软件', aboutEn: 'AI, algorithms and software' },
  { slug: 'behaviour', zh: '人类行为观察站', en: 'Human Behaviour Station', aboutZh: '心理、关系与日常生活', aboutEn: 'Minds, relationships and everyday life' },
  { slug: 'unsolved', zh: '未解决问题登记处', en: 'Registry of Unsolved Problems', aboutZh: '日常里还没有答案的问题', aboutEn: 'Everyday questions still without an answer' },
  { slug: 'futures', zh: '未来事务办公室', en: 'Office of Future Affairs', aboutZh: '趋势、预测与规划', aboutEn: 'Trends, forecasts and plans' },
  { slug: 'limits', zh: '科学边界委员会', en: 'Committee on the Limits of Science', aboutZh: '伦理、风险与规范', aboutEn: 'Ethics, risk and rules' },
  { slug: 'bias', zh: '认知偏差监察室', en: 'Cognitive Bias Watch', aboutZh: '经济、管理、教育与传播里的判断', aboutEn: 'Judgement in economics, management, education and media' },
  { slug: 'records', zh: '学术档案管理局', en: 'Bureau of Academic Records', aboutZh: '文学、历史、语言与哲学', aboutEn: 'Literature, history, language and philosophy' },
  { slug: 'file-zero', zh: '第零号档案室', en: 'File Zero', aboutZh: '佚名、手稿与旧档', aboutEn: 'Anonymous papers, manuscripts and old files' },
  { slug: 'retired-theories', zh: '失效理论回收站', en: 'Retired Theories', aboutZh: '理论，和被推翻的理论', aboutEn: 'Theories, including the overturned ones' },
  { slug: 'failed-projects', zh: '失败项目管理处', en: 'Office of Failed Projects', aboutZh: '复盘，和没做完的事', aboutEn: 'Post-mortems and unfinished work' },
  { slug: 'anomalies', zh: '异常现象调查局', en: 'Bureau of Anomalies', aboutZh: '怪谈，和说不通的现象', aboutEn: 'Strange tales and things that do not add up' },
  { slug: 'unconventional', zh: '非常规科学研究所', en: 'Institute of Unconventional Science', aboutZh: '不可能的设想，照样认真做', aboutEn: 'Impossible ideas, worked through seriously' },
  { slug: 'useless', zh: '无用知识管理局', en: 'Bureau of Useless Knowledge', aboutZh: '冷知识与杂学', aboutEn: 'Trivia and odd learning' },
  { slug: 'counterintuitive', zh: '反常识实验室', en: 'Counterintuition Lab', aboutZh: '悖论与反直觉', aboutEn: 'Paradoxes and the counterintuitive' },
  { slug: 'parallel', zh: '平行假设研究室', en: 'Parallel Hypotheses', aboutZh: '假如事情不是这样', aboutEn: 'What if things were otherwise' },
  { slug: 'absurd', zh: '荒诞事务办公室', en: 'Office of Absurd Affairs', aboutZh: '荒诞论文、故事与玩笑', aboutEn: 'Absurd papers, stories and jokes' },
]

const BY_SLUG = new Map(TOPICS.map((topic) => [topic.slug, topic]))
const BY_UNIT = new Map(TOPICS.map((topic) => [topic.zh, topic]))

export const topicBySlug = (slug: string | undefined) => (slug ? BY_SLUG.get(slug) : undefined)

/** `unit` is on every work of the shared library; a work from elsewhere is read by the same rules. */
export const topicOfWork = (work: ClassifiableWork & { unit?: string }): Topic | undefined => BY_UNIT.get(work.unit ?? unitOfWork(work))

/** The topics that have works here, the fullest first. A topic with none is not offered. */
export function topicsOf(works: readonly (ClassifiableWork & { unit?: string })[]): { topic: Topic; count: number }[] {
  const counts = new Map<Topic, number>()
  for (const work of works) {
    const topic = topicOfWork(work)
    if (topic) counts.set(topic, (counts.get(topic) ?? 0) + 1)
  }
  return TOPICS.flatMap((topic) => (counts.has(topic) ? [{ topic, count: counts.get(topic)! }] : [])).sort((a, b) => b.count - a.count)
}

/** The three sections that carry works, with how many of a topic's works are in each. */
export function sectionsOfTopic(topic: Topic, works: readonly (ClassifiableWork & { unit?: string })[]): Partial<Record<StorySection, number>> {
  const counts: Partial<Record<StorySection, number>> = {}
  for (const work of works) {
    if (topicOfWork(work) !== topic) continue
    const section = sectionOfWork(work)
    counts[section] = (counts[section] ?? 0) + 1
  }
  return counts
}

export interface TopicSearch { topic?: string; page?: number }

/** Reads ?topic= and ?page=. An unknown topic is dropped, so the address shows the section instead of an error. */
export function readTopicSearch(search: Record<string, unknown>): TopicSearch {
  const topic = typeof search.topic === 'string' ? topicBySlug(search.topic) : undefined
  const page = Number(search.page)
  // The router merges validated search into the original parameters. Omitted keys retain invalid raw values.
  return { topic: topic?.slug, page: topic && Number.isSafeInteger(page) && page > 1 ? page : undefined }
}
