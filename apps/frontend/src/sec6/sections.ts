/** The six sections. Menu labels and purposes come from the brief; each has a picture of its own in /public/sec6. */
export type SectionKey = 'advances' | 'perspectives' | 'open' | 'rubbish' | 'inquiry' | 'ailab'

/** The colour a page is printed in. Pages outside the six sections, and the homepage, stay in ink. */
export type Hue = SectionKey | 'ink'

export interface Section {
  key: SectionKey
  en: string
  zh: string
  to: '/advances' | '/perspectives' | '/open' | '/rubbish' | '/inquiry' | '/ai-lab'
  purposeEn: string
  purposeZh: string
  /** One sentence for the section's own title area. */
  leadEn: string
  leadZh: string
}

export const SECTIONS: readonly Section[] = [
  {
    key: 'advances', en: 'Advances', zh: '科学前沿', to: '/advances',
    purposeEn: 'Follow discoveries', purposeZh: '追踪新发现',
    leadEn: 'Research frontiers, papers explained, and science reported so that anyone can follow it.',
    leadZh: '研究前沿、论文解读，和谁都能读懂的科学报道。',
  },
  {
    key: 'perspectives', en: 'Perspectives', zh: '未来展望', to: '/perspectives',
    purposeEn: 'Consider what comes next', purposeZh: '想想接下来会怎样',
    leadEn: 'Essays and analysis on where science is going, and what it does to the people who make it.',
    leadZh: '关于科学往哪里去、又怎样改变做科学的人：长文与分析。',
  },
  {
    key: 'open', en: 'Open', zh: '开放平台', to: '/open',
    purposeEn: 'Discuss and collaborate', purposeZh: '讨论与协作',
    leadEn: 'Ask, answer, compare notes, find people. No credentials needed to start.',
    leadZh: '提问、回答、交换经验、找人一起做。开口不需要资格。',
  },
  {
    key: 'rubbish', en: 'Rubbish', zh: '荒诞科学', to: '/rubbish',
    purposeEn: 'Explore absurd research', purposeZh: '探索荒诞研究',
    leadEn: 'In the absurd, we find kindred spirits.',
    leadZh: '于荒诞处，见同路人。',
  },
  {
    key: 'inquiry', en: 'Inquiry', zh: '质疑交锋', to: '/inquiry',
    purposeEn: 'Examine evidence', purposeZh: '检验证据',
    leadEn: 'Find a published paper, understand a concern about it, and check the evidence yourself.',
    leadZh: '找到一篇已发表的论文，看懂针对它的质疑，再自己核对证据。',
  },
  {
    key: 'ailab', en: 'AI Lab', zh: 'AI 实验室', to: '/ai-lab',
    purposeEn: 'Use research tools', purposeZh: '使用研究工具',
    leadEn: 'Research tools that work beside you. The first is an assistant for your papers, notes and deadlines.',
    leadZh: '和你一起工作的研究工具。第一个，是帮你管论文、笔记和截止日的助手。',
  },
]

export const sectionOf = (key: SectionKey): Section => SECTIONS.find((section) => section.key === key)!

export const sectionName = (section: Section, en: boolean) => (en ? section.en : section.zh)
