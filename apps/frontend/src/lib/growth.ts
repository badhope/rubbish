/** 成长体系的展示口径；权限仍只看身份轴，称号和勋章都不改变权限。 */

export type TitleKey =
  | 'newcomer'
  | 'regular'
  | 'night_reader'
  | 'warden'
  | 'collator'
  | 'lead_writer'
  | 'chronicler'
  | 'night_watch'
  | 'lamp_keeper'
  | 'archivist'

export const TITLE_TEXT: Record<TitleKey, { zh: string; en: string; line: string; lineEn: string }> = {
  newcomer: { zh: '初来', en: 'Newcomer', line: '刚推门进来，先读几篇。', lineEn: 'Just through the door. Read a few pieces first.' },
  regular: { zh: '常客', en: 'Regular', line: '知道哪张桌子常有人。', lineEn: 'You know which tables tend to be occupied.' },
  night_reader: { zh: '夜读者', en: 'Night reader', line: '灯关了，稿子还亮着。', lineEn: 'The lamp is off; the manuscript is still lit.' },
  warden: { zh: '巡场人', en: 'Groundskeeper', line: '在各条阅读线之间走走。', lineEn: 'You walk between the reading lines.' },
  collator: { zh: '校勘者', en: 'Collator', line: '会为一句话回去核原文。', lineEn: 'You go back to the source for one sentence.' },
  lead_writer: { zh: '主笔', en: 'Lead writer', line: '开始把零散的判断写成一篇。', lineEn: 'You begin turning scattered judgments into a piece.' },
  chronicler: { zh: '编年者', en: 'Chronicler', line: '把发生过的事按顺序放好。', lineEn: 'You put what happened in order.' },
  night_watch: { zh: '守夜人', en: 'Night watch', line: '在别人不看的时候看着。', lineEn: 'You keep watch when others look away.' },
  lamp_keeper: { zh: '掌灯人', en: 'Lamp keeper', line: '替后来的人留一盏灯。', lineEn: 'You leave a lamp for whoever comes next.' },
  archivist: { zh: '档案管理员', en: 'Archivist', line: '记得这里每一版为什么改。', lineEn: 'You remember why every version changed.' },
}
export function titleText(key: string | null | undefined, lang: 'zh' | 'en' = 'zh') {
  const row = key ? TITLE_TEXT[key as TitleKey] : undefined
  if (!row) return lang === 'en' ? 'Reader' : '读者'
  return lang === 'en' ? row.en : row.zh
}

export function titleLine(key: string | null | undefined, lang: 'zh' | 'en' = 'zh') {
  const row = key ? TITLE_TEXT[key as TitleKey] : undefined
  if (!row) return lang === 'en' ? 'Still on the way.' : '还在路上。'
  return lang === 'en' ? row.lineEn : row.line
}

export const BADGE_TIERS: Record<
  string,
  { zh: string; en: string; className: string; rank: number }
> = {
  bronze: { zh: '铜', en: 'Bronze', className: 'medal-bronze', rank: 1 },
  silver: { zh: '银', en: 'Silver', className: 'medal-silver', rank: 2 },
  gold: { zh: '金', en: 'Gold', className: 'medal-gold', rank: 3 },
  special: { zh: '异', en: 'Special', className: 'medal-special', rank: 4 },
}

export const BADGE_CATEGORY_ORDER = [
  '阅读',
  '讨论',
  '作品',
  '互评',
  '内容整理',
  '收藏',
  '关注',
  '习惯',
  '探索',
]

export const BADGE_CATEGORY_LINE: Record<string, string> = {
  阅读: '读到哪里，证据就在哪里。',
  讨论: '把话留在公开处。',
  作品: '写完，才算真的开始。',
  互评: '替另一位作者看一遍。',
  内容整理: '让稿子能被人找到、读完。',
  收藏: '给自己留一条回程路。',
  关注: '跟着一个人、一条线走。',
  习惯: '不是爆发，是还在。',
  探索: '去没去过的那一栏。',
}

export const FRAME_TEXT: Record<string, string> = {
  manuscript: '手稿边',
  seal: '朱印',
  'level-brass': '铜线',
  'level-silver': '银线',
  'level-lamp': '灯环',
}

export const LEVEL_FRAMES = [
  { level: 5, key: 'level-brass', zh: '铜线', en: 'Brass rule', line: '校勘者的边线，给愿意回头核原文的人。', lineEn: 'A collator’s edge for those who go back to the source.' },
  { level: 8, key: 'level-silver', zh: '银线', en: 'Silver rule', line: '守夜人的边线，别人不看时你还在。', lineEn: 'A night watch edge for staying when others look away.' },
  { level: 10, key: 'level-lamp', zh: '灯环', en: 'Lamp ring', line: '档案管理员的灯环，给后来的人留一点路。', lineEn: 'A lamp ring for leaving a little light for whoever comes next.' },
] as const

export function levelFrameKeys(level: number): string[] {
  return LEVEL_FRAMES.filter((frame) => level >= frame.level).map((frame) => frame.key)
}

export function frameText(key: string | null | undefined, lang: 'zh' | 'en' = 'zh') {
  if (!key) return lang === 'en' ? 'Default' : '默认'
  if (lang === 'en') {
    if (key === 'manuscript') return 'Manuscript edge'
    if (key === 'seal') return 'Red seal'
    const level = LEVEL_FRAMES.find((frame) => frame.key === key)
    if (level) return level.en
    return key
  }
  return FRAME_TEXT[key] ?? key
}

export const LEVEL_COPY = [
  { level: 1, key: 'newcomer', short: '先读几篇，知道这里在做什么。', shortEn: 'Read a few pieces; learn what this place does.' },
  { level: 2, key: 'regular', short: '开始认得几张常出现的名字。', shortEn: 'You start recognising a few recurring names.' },
  { level: 3, key: 'night_reader', short: '有了自己的阅读时段。', shortEn: 'You have found your own reading hours.' },
  { level: 4, key: 'warden', short: '会从一条线走到另一条线。', shortEn: 'You move from one reading line to another.' },
  { level: 5, key: 'collator', short: '开始为一句话回去核原文。', shortEn: 'You go back to the source for a single sentence.' },
  { level: 6, key: 'lead_writer', short: '能把零散判断写成一篇。', shortEn: 'You can turn scattered judgments into a piece.' },
  { level: 7, key: 'chronicler', short: '记得事情发生的顺序。', shortEn: 'You remember the order in which things happened.' },
  { level: 8, key: 'night_watch', short: '别人不看时，你还在。', shortEn: 'You are still there when others look away.' },
  { level: 9, key: 'lamp_keeper', short: '给后来的人留一点路。', shortEn: 'You leave a little light for whoever comes next.' },
  { level: 10, key: 'archivist', short: '记得每一版为什么改。', shortEn: 'You remember why every version changed.' },
] as const


/** 勋章英文名与说明；中文名与说明仍由后端返回，避免两套口径打架。 */
export const BADGE_EN: Record<string, { name: string; description: string }> = {
  'read.first': { name: 'First page', description: 'Finish reading your first piece.' },
  'read.10': { name: 'Well read', description: 'Finish ten pieces.' },
  'read.50': { name: 'Bookworm', description: 'Finish fifty pieces.' },
  'read.100': { name: 'A hundred volumes', description: 'Finish one hundred pieces.' },
  'member.1': { name: 'A year together', description: 'Join the community for a full year.' },
  'member.3': { name: 'Witness', description: 'Join the community for three years.' },
  'read.150': { name: 'Library', description: 'Finish one hundred and fifty pieces.' },
  'read.allday': { name: 'All-nighter', description: 'Read for more than three hours in one day.' },
  'comment.first': { name: 'First word', description: 'Leave your first comment.' },
  'comment.25': { name: 'In the room', description: 'Leave twenty-five comments.' },
  'comment.100': { name: 'Public square', description: 'Leave one hundred comments.' },
  'library.first': { name: 'First shelf', description: 'Create your first reading list.' },
  'library.50': { name: 'Shelf keeper', description: 'Save fifty entries.' },
  'follow.5': { name: 'Following', description: 'Follow five authors.' },
  'subscribe.3': { name: 'Topic map', description: 'Subscribe to three topics.' },
  'submit.first': { name: 'First piece', description: 'Publish your first piece.' },
  'submit.accepted': { name: 'In print', description: 'Get your first piece published.' },
  'submit.5': { name: 'Prolific', description: 'Publish five pieces.' },
  'submit.rejected': { name: 'Still here', description: 'Keep publishing after a first rejection.' },
  'review.first': { name: 'First review', description: 'Complete your first peer review.' },
  'review.10': { name: 'Review anchor', description: 'Complete ten peer reviews.' },
  'review.30': { name: 'Gatekeeper', description: 'Complete thirty peer reviews.' },
  'editor.first': { name: 'First decision', description: 'Make your first content decision.' },
  'editor.50': { name: 'Decision maker', description: 'Make fifty content decisions.' },
  'streak.7': { name: 'Seven days', description: 'Read seven days in a row.' },
  'streak.30': { name: 'Month regular', description: 'Read thirty days in a row.' },
  'streak.100': { name: 'Hundred days', description: 'Read one hundred days in a row.' },
  'explore.all-disciplines': { name: 'All rooms', description: 'Read one piece in every topic section.' },
  'explore.night': { name: '3 a.m. citation', description: 'Finish a piece between 2 and 5 a.m.' },
  'explore.early': { name: 'Before eight', description: 'Finish a piece between 5 and 7 a.m.' },
}

export const BADGE_CATEGORY_LINE_EN: Record<string, string> = {
  阅读: 'Where you read leaves a trace.',
  讨论: 'Keep the argument in public.',
  作品: 'It begins when it is finished.',
  互评: 'Read one more author carefully.',
  内容整理: 'Make the work findable and readable.',
  收藏: 'Leave yourself a way back.',
  关注: 'Follow a person, or a line.',
  习惯: 'Not a burst. Still here.',
  探索: 'Go into the room you skipped.',
}

export const BADGE_CATEGORY_EN: Record<string, string> = {
  阅读: 'Reading',
  讨论: 'Discussion',
  作品: 'Work',
  互评: 'Peer review',
  内容整理: 'Editing',
  收藏: 'Library',
  关注: 'Following',
  习惯: 'Habit',
  探索: 'Exploration',
}

export function badgeName(key: string, fallback: string, lang: 'zh' | 'en') {
  return lang === 'en' ? BADGE_EN[key]?.name ?? fallback : fallback
}

export function badgeDescription(key: string, fallback: string, lang: 'zh' | 'en') {
  return lang === 'en' ? BADGE_EN[key]?.description ?? fallback : fallback
}

export function badgeCategoryLine(category: string, fallback: string, lang: 'zh' | 'en') {
  return lang === 'en' ? BADGE_CATEGORY_LINE_EN[category] ?? fallback : fallback
}

export function badgeCategory(category: string, lang: 'zh' | 'en') {
  return lang === 'en' ? BADGE_CATEGORY_EN[category] ?? category : category
}

export function badgeGlyph(key: string, fallback: string, lang: 'zh' | 'en') {
  if (lang === 'en') return (BADGE_EN[key]?.name ?? fallback).slice(0, 1).toUpperCase()
  return fallback.slice(0, 1)
}
