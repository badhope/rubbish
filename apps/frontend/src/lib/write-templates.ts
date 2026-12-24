/**
 * 作品主题对应的正文骨架。
 *
 * 只在作者主动点击“套用模板（选填）”或从指南页带 ?template= 进入时填入；
 * 不会覆盖已有草稿。模板只给结构，不替作者写内容。
 */

export type WriteTemplateId = 'research' | 'absurd' | 'free'

export interface WriteTemplate {
  id: WriteTemplateId
  label: string
  hint: string
  body: string
}

export const WRITE_TEMPLATES: Record<WriteTemplateId, WriteTemplate> = {
  research: {
    id: 'research',
    label: '研究长文',
    hint: '摘要、关键词、问题、材料与方法、结果、讨论、结论与边界、参考文献',
    body: [
      '## 摘要',
      '',
      '用两三句话写清：问题是什么、用了什么材料、发现了什么、边界在哪。',
      '',
      '## 关键词',
      '',
      '关键词1；关键词2；关键词3',
      '',
      '## 1 引言',
      '',
      '现象是什么，为什么值得写，已有的说法漏了什么。',
      '',
      '## 2 材料与方法',
      '',
      '数据、样本、文本、访谈、实验或论证框架；让别人能沿着你的路再走一遍。',
      '',
      '## 3 结果',
      '',
      '材料说明了什么。数字、图表与引文给出来源。',
      '',
      '## 4 讨论',
      '',
      '结论能推到哪，推不到哪；有哪些竞争解释，还有哪些没做完。',
      '',
      '## 5 结论与边界',
      '',
      '四到六句，重申核心发现，不引入新材料。',
      '',
      '## 参考文献',
      '',
      '',
    ].join('\n'),
  },
  absurd: {
    id: 'absurd',
    label: '荒诞写作',
    hint: '虚构创作声明、设定与规则、论证、反例与边界、参考文献',
    body: [
      '> 虚构创作',
      '',
      '## 摘要',
      '',
      '用两三句话交代这个荒诞命题，以及它要模仿的论述方式。',
      '',
      '## 关键词',
      '',
      '关键词1；关键词2；关键词3',
      '',
      '## 1 设定与规则',
      '',
      '在什么条件下，这个结论才成立？把设定、材料与规则交代清楚。',
      '',
      '## 2 论证',
      '',
      '沿着设定一步步推，允许结论荒唐，但推理要站得住。',
      '',
      '## 3 反例与边界',
      '',
      '哪里推不下去，哪些地方是故意留的口子，写明白。',
      '',
      '## 4 结论',
      '',
      '四到六句，回到命题本身。',
      '',
      '## 参考文献',
      '',
      '真实资料给真实出处；编造的参考资料请逐条标注“虚构出处”。',
      '',
    ].join('\n'),
  },
  free: {
    id: 'free',
    label: '自由创作',
    hint: '开头一句、正文、结语；小说、随笔、评论、科普、教程都可以',
    body: [
      '开头一句：用一句话把读者带进来。',
      '',
      '## 正文',
      '',
      '',
      '## 结语',
      '',
      '',
    ].join('\n'),
  },
}

export const WRITE_TEMPLATE_IDS: WriteTemplateId[] = ['research', 'absurd', 'free']

export function isWriteTemplateId(value: unknown): value is WriteTemplateId {
  return typeof value === 'string' && value in WRITE_TEMPLATES
}