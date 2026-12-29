/**
 * MISSING API: a mark that tells real research, fiction, satire and thought experiments apart.
 *
 * `track` separates empirical from absurd papers and `content_genre` knows stories; satire and thought experiments
 * have no field. These works say in their own title, abstract or opening lines what they are ("本文为虚构创作",
 * "本文是一篇纯粹的思想实验", "本文是一项讽刺性模拟研究"), so the mark repeats the author. A work that says nothing
 * keeps the type the site already prints. Production needs the author to choose one when submitting.
 */
export type Mark = 'fiction' | 'satire' | 'thought'
export const DECLARED: Record<Mark, readonly number[]> = {
  fiction: [342, 341, 340, 92, 58, 44],
  satire: [241, 193, 173, 99, 60, 59, 43],
  thought: [273, 252, 239, 224, 218, 211, 206, 145, 133, 112, 100, 97],
}
const MARK_OF = new Map<number, Mark>((Object.entries(DECLARED) as [Mark, readonly number[]][]).flatMap(([mark, ids]) => ids.map((id) => [id, mark] as const)))
export const declaredMark = (id: number): Mark | undefined => MARK_OF.get(id)
