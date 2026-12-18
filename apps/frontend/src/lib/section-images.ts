/**
 * Section and topic illustrations.
 *
 * The catalog hub used to be plain type: the three writing tracks and the
 * topic index were readable but visually empty next to article covers. These
 * images are deliberately decorative (alt=""), so the adjacent title remains
 * the source of truth for screen readers.
 *
 * Files live in `public/sections/`; all are 3:2, 1200×800 JPEGs generated for
 * this site and kept in one muted green / natural-light family. 240/480/800
 * WebP variants are generated alongside them; topic cards show a 64px thumb
 * and should not download the 1200px original.
 */
export const TRACK_IMAGES: Record<'serious' | 'absurd' | 'essay', string> = {
  serious: '/sections/empirical.jpg',
  absurd: '/sections/absurd.jpg',
  essay: '/sections/free-writing.jpg',
}

const TOPIC_IMAGES: Record<string, string> = {
  // Chinese labels returned by /api/catalog/stats.
  心理学: '/sections/psychology.jpg',
  生命科学: '/sections/life-sciences.jpg',
  信息科学: '/sections/information-science.jpg',
  管理学: '/sections/management.jpg',
  人文与文化研究: '/sections/humanities.jpg',
  数学与统计: '/sections/math.jpg',
  社会科学: '/sections/social-sciences.jpg',
  物理与宇宙学: '/sections/physics.jpg',
  生态与环境科学: '/sections/ecology.jpg',
  计算机科学: '/sections/computer.jpg',
  哲学: '/sections/philosophy.jpg',
  社会学: '/sections/sociology.jpg',
  地球科学: '/sections/earth.jpg',
  新闻传播学: '/sections/journalism.jpg',
  中国语言文学: '/sections/chinese.jpg',
  临床医学: '/sections/clinical.jpg',
  交通运输工程: '/sections/transport.jpg',
  民族学: '/sections/ethnology.jpg',
  生物学: '/sections/biology.jpg',

  // English labels, for clients that translate discipline names.
  Psychology: '/sections/psychology.jpg',
  'Life sciences': '/sections/life-sciences.jpg',
  'Information science': '/sections/information-science.jpg',
  Management: '/sections/management.jpg',
  'Humanities & cultural studies': '/sections/humanities.jpg',
  'Mathematics & statistics': '/sections/math.jpg',
  'Social sciences': '/sections/social-sciences.jpg',
  'Physics & cosmology': '/sections/physics.jpg',
  'Ecology & environmental science': '/sections/ecology.jpg',
  'Computer science': '/sections/computer.jpg',
  Philosophy: '/sections/philosophy.jpg',
  Sociology: '/sections/sociology.jpg',
  'Earth sciences': '/sections/earth.jpg',
  'Journalism & communication': '/sections/journalism.jpg',
  'Chinese language & literature': '/sections/chinese.jpg',
  'Clinical medicine': '/sections/clinical.jpg',
  'Transportation engineering': '/sections/transport.jpg',
  Ethnology: '/sections/ethnology.jpg',
  Biology: '/sections/biology.jpg',
}

export function topicImage(name: string): string | null {
  return TOPIC_IMAGES[name] ?? null
}

/** 把 `/sections/<slug>.jpg` 换成同名的 WebP 变体路径。 */
export function sectionImageVariant(src: string, width: 240 | 480 | 800): string {
  return src.replace(/\.jpg$/i, `-${width}.webp`)
}

export function sectionImageSrcSet(src: string): string {
  return [
    `${sectionImageVariant(src, 480)} 480w`,
    `${sectionImageVariant(src, 800)} 800w`,
    `${src} 1200w`,
  ].join(', ')
}

export function topicImageThumb(name: string): string | null {
  const src = topicImage(name)
  return src ? sectionImageVariant(src, 240) : null
}
