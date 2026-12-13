// 论坛问题 → 投稿向导的纯数据转换。
// 这里只生成可以编辑的起点：标题沿用问题，正文给五段骨架，末尾留原问题回链。
// 不在提交接口上新增字段，避免为一个入口做数据库迁移。

export interface QuestionSeed {
  id: number
  title: string
  body: string
  kind?: string | null
}

/** 把问题正文折成一段可删改的开头，避免作者面对空白摘要。 */
export function questionAbstract(question: QuestionSeed): string {
  const body = question.body.trim()
  return body ? body.slice(0, 1200) : question.title.trim()
}

/** 标题里的方括号和反斜杠要转义，否则 Markdown 链接会被标题本身截断。 */
function markdownLinkLabel(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/([\\[\]])/g, '\\$1').trim()
}

/** 小问题文章的统一骨架；原问题链接在正文顶部，发布后仍然可点回去。 */
export function questionDraft(question: QuestionSeed): string {
  const title = markdownLinkLabel(question.title)
  return [
    `> 本文从一个问题开始：[${title}](/forum/${question.id})`,
    '',
    '## 一句话回答',
    '',
    '（先给判断，不要铺垫。三句话内说清你站在哪一边。）',
    '',
    '## 三条证据',
    '',
    '1. ',
    '2. ',
    '3. ',
    '',
    '## 哪里可能错',
    '',
    '（反例、样本偏差，或者你没法验证的部分。）',
    '',
    '## 怎么继续验证',
    '',
    '（留一个别人能接手的动作：换样本、补数据，或做一次小实验。）',
    '',
  ].join('\n')
}

/** 把「小问题」并进已有标签，保留作者自己写的标签和原有顺序。 */
export function withQuestionTag(raw: string, tag = '小问题'): string {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const part of raw.split(/[,，;；\n]/)) {
    const value = part.trim()
    if (!value) continue
    const key = value.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(value)
  }
  if (!tags.some((value) => value.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
    tags.unshift(tag)
  }
  return tags.join(', ')
}

/** 提交时把标签、主话题、细分方向合并去重；后端在 tags 为空时才补学科，这里先补齐。 */
export function submissionTags(raw: string, discipline: string, subdiscipline: string): string[] {
  const tags: string[] = []
  const seen = new Set<string>()
  for (const value of [raw, discipline, subdiscipline]) {
    for (const part of value.split(/[,，;；\n]/)) {
      const tag = part.trim()
      if (!tag) continue
      const key = tag.toLocaleLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      tags.push(tag)
    }
  }
  return tags
}
