import * as v from 'valibot'
import { createLocalStore, newId } from './store'

/**
 * MISSING API: homepage news. No endpoint, table or upload exists for it in 1.85.2.
 *
 * Production needs: news (headline, standfirst, body, optional English versions, cover, alt text, status,
 * position, published_at, author), write access for editor-in-chief and admin only, and a cover upload that
 * accepts the 1600 × 900 crop made here. Reading follows the same wall as the rest of the site.
 */
const storySchema = v.object({
  id: v.string(),
  headline: v.string(),
  headlineEn: v.optional(v.string()),
  dek: v.string(),
  dekEn: v.optional(v.string()),
  /** Paragraphs separated by a blank line. */
  body: v.string(),
  bodyEn: v.optional(v.string()),
  cover: v.string(),
  coverAlt: v.string(),
  status: v.picklist(['draft', 'published']),
  publishedAt: v.nullable(v.string()),
  updatedAt: v.string(),
  by: v.string(),
})
export type NewsStory = v.InferOutput<typeof storySchema>
const newsSchema = v.array(storySchema)

/** Covers are always stored at this size, whatever was uploaded. */
export const COVER = { width: 1600, height: 900 } as const
export const HEADLINE_MAX = 48

const at = (daysAgo: number) => new Date(Date.UTC(2026, 11, 24, 8) - daysAgo * 86_400_000).toISOString()

const SEED: NewsStory[] = [
  {
    id: 'a-new-name',
    headline: '我们有了新名字：科情六处',
    headlineEn: 'We have a new name: Scientific Intelligence Sec.6',
    dek: '荒诞研究的档案一篇不少，成为六个栏目之一。',
    dekEn: 'The archive of absurd research stays whole, as one of six sections.',
    body: '科情六处是一个面向人工智能时代的开放科学传播与探索平台。中文名是科情六处，英文名是 Scientific Intelligence Sec.6。\n\n从今天起，站点分成六个栏目：科学前沿、未来展望、开放平台、荒诞科学、质疑交锋和 AI 实验室。原来的作品、讨论、书库和工具都在，链接也都没有变。\n\n荒诞科学沿用 Rubbish 这个名字。于荒诞处，见同路人。',
    bodyEn: 'Scientific Intelligence Sec.6 is an open platform for sharing and exploring science in the age of AI. In Chinese it is 科情六处.\n\nThe site now has six sections: Advances, Perspectives, Open, Rubbish, Inquiry and AI Lab. The works, discussions, books and tools are all still here, at the same addresses.\n\nThe absurd section keeps the name Rubbish. In the absurd, we find kindred spirits.',
    cover: '/sec6/news-name.webp', coverAlt: '黑底上一架发金光的浑仪，几道带刻度的环套在一起', status: 'published', publishedAt: at(1), updatedAt: at(1), by: '周主编',
  },
  {
    id: 'inquiry-opens',
    headline: '质疑交锋：一条质疑，要能被别人核对',
    headlineEn: 'Inquiry: a concern should be something others can check',
    dek: '写明论文、位置和证据；读者可以记录“已核实”，也可以指出质疑本身有误。',
    dekEn: 'Name the paper, the place and the evidence. Readers can record a check, or point out that the concern itself is wrong.',
    body: '在质疑交锋里，一条质疑总是和它所说的论文放在一起：领域、期刊、标题、DOI、作者和机构。\n\n“已核实”只说明有读者看到了同样的问题，不等于机构的认定。学术分歧、未经证实的质疑、正在进行的调查、机构认定的学术不端，以及与不端无关的撤稿，是五件不同的事，页面会把它们分开写。\n\n作者随时可以回应，更正会和最初的观察放在一起。',
    bodyEn: 'In Inquiry a concern always sits beside the paper it is about: field, journal, title, DOI, authors and institution.\n\n“I verified this” says that a reader saw the same thing. It is not an institutional finding. A scholarly disagreement, an unverified concern, an active investigation, a formal finding of misconduct and a retraction unrelated to misconduct are five different things, and the page keeps them apart.\n\nAuthors can respond at any time, and corrections appear beside the original observation.',
    cover: '/sec6/news-inquiry.webp', coverAlt: '浑仪竖立的子午环转到正面，泛着银灰的光', status: 'published', publishedAt: at(3), updatedAt: at(3), by: '周主编',
  },
  {
    id: 'assistant-in-ai-lab',
    headline: '奶龙的助手，搬进 AI 实验室',
    headlineEn: 'Nailong’s Assistant moves into AI Lab',
    dek: '还是原来的学术助手：资料只属于你自己的账号，登录后使用。',
    dekEn: 'The same academic assistant: your material stays in your own account, and you sign in to use it.',
    body: '学术助手现在是 AI 实验室的第一个工具。对话、研究日志、项目、待办、文献和引用格式都和以前一样，原来的地址也照常能打开。\n\n你的项目、日志和文献只对你自己可见，不会出现在任何公开列表里。',
    bodyEn: 'The academic assistant is now the first tool in AI Lab. Conversations, the research log, projects, tasks, references and citation formats work as before, and the old address still opens.\n\nYour projects, notes and references are visible to you alone. They never appear in a public list.',
    cover: '/sec6/news-assistant.webp', coverAlt: '浑仪中央的窥管斜立着，泛着紫光', status: 'published', publishedAt: at(6), updatedAt: at(6), by: '周主编',
  },
  {
    id: 'whole-books',
    headline: '书库里有整本书，可以坐下来读完',
    headlineEn: 'The library holds whole books, to sit down and finish',
    dek: '不是摘要，也不是书单。首册是《永乐大典 · 数字重刊》。',
    dekEn: 'Not summaries, not reading lists. The first title is the Yongle Encyclopedia, digitally reissued.',
    body: '书库在页面右上角，和工具放在一起。首册《永乐大典 · 数字重刊》已经可以在线阅读。',
    bodyEn: 'Books are at the top right, beside Tools. The first title, the Yongle Encyclopedia, can be read online.',
    cover: '/sec6/news-books.webp', coverAlt: '浑仪的黄道环转到正面，泛着赭黄的光', status: 'published', publishedAt: at(12), updatedAt: at(12), by: '周主编',
  },
]

/** The array is the running order: the editor puts the stories in it, not the clock. */
export const newsStore = createLocalStore<NewsStory[]>('sec6.example.news.v1', () => SEED, (data) => v.is(newsSchema, data))

export const publishedNews = (stories: readonly NewsStory[]) => stories.filter((story) => story.status === 'published')

export const blankStory = (by: string): NewsStory => ({
  id: newId('news'), headline: '', dek: '', body: '', cover: '', coverAlt: '', status: 'draft', publishedAt: null, updatedAt: new Date().toISOString(), by,
})

export function saveStory(story: NewsStory): boolean {
  if (!story.headline.trim() || (story.status === 'published' && (!story.body.trim() || !story.cover))) return false
  return newsStore.set((all) => (all.some((item) => item.id === story.id) ? all.map((item) => (item.id === story.id ? story : item)) : [story, ...all]))
}

export function moveStory(id: string, by: -1 | 1): boolean {
  return newsStore.set((all) => {
    const from = all.findIndex((item) => item.id === id)
    const to = from + by
    if (from < 0 || to < 0 || to >= all.length) return all
    const next = [...all]
    ;[next[from], next[to]] = [next[to], next[from]]
    return next
  })
}

/** The words in the reader's language when the editor gave them, otherwise as written. */
export const newsText = (story: NewsStory, en: boolean) => ({
  headline: (en && story.headlineEn?.trim()) || story.headline,
  dek: (en && story.dekEn?.trim()) || story.dek,
  body: (en && story.bodyEn?.trim()) || story.body,
})
