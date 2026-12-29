/**
 * The full names and the shared short name for compact labels.
 * index.html, the manifest and the backend keep their own copies, and name.test.ts compares them.
 */
export const NAME_ZH = '科情六处'
export const NAME_SHORT = 'si6'
export const NAME_EN_LINES = ['Scientific Intelligence', 'Sec.6'] as const
export const NAME_EN = `${NAME_EN_LINES[0]} ${NAME_EN_LINES[1]}`

export const siteName = (en: boolean) => (en ? NAME_EN : NAME_ZH)
