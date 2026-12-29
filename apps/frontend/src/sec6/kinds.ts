import { essayGenreLabel } from '@/lib/essay-genres'
import { translateText } from '@/lib/i18n'
import { declaredMark, type Mark } from './local/declared'

interface Kinded { id: number; content_track?: string | null; content_genre?: string | null; track?: string | null }
export type Kind = 'research' | Mark

/** Four kinds a reader must never mix up. */
export const KINDS: Record<Kind, { zh: string; en: string; zhMeans: string; enMeans: string }> = {
  research: { zh: '真实研究', en: 'Real research', zhMeans: '有真实的材料、数据或文献', enMeans: 'Real material, data or sources' },
  fiction: { zh: '虚构作品', en: 'Fiction', zhMeans: '人物、数据和实验都是编的', enMeans: 'People, data and experiments are made up' },
  satire: { zh: '讽刺作品', en: 'Satire', zhMeans: '借论文的样子说别的事', enMeans: 'Borrows the form of a paper to make a point' },
  thought: { zh: '思想实验', en: 'Thought experiment', zhMeans: '在脑子里推演，没有做过', enMeans: 'Reasoned through, never carried out' },
}

export const markOf = (work: Kinded): Mark | undefined => declaredMark(work.id) ?? (work.content_genre === 'fiction' ? 'fiction' : undefined)

/** What a work is: what its author says, then whether it is empirical, then the type the site already prints. */
export function kindOf(work: Kinded): { key: Kind | null; zh: string; en: string } {
  const mark = markOf(work)
  if (mark) return { key: mark, ...KINDS[mark] }
  if (work.content_track !== 'essay' && work.track === 'serious') return { key: 'research', ...KINDS.research }
  const zh = work.content_track === 'essay' ? essayGenreLabel(work.content_genre) : '荒诞写作'
  return { key: null, zh, en: EXTRA[zh] ?? translateText(zh, 'en') }
}

const EXTRA: Record<string, string> = { 荒诞整活: 'Free writing', 小说故事: 'Story', 评论杂谈: 'Commentary', 指南攻略: 'Guide', 吐槽: 'Rant', 自由创作: 'Free writing' }
