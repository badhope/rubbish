export const FIELD_SECTIONS = ['works', 'people', 'coverage'] as const
export type FieldSection = (typeof FIELD_SECTIONS)[number]

export interface FieldViewSearch {
  section?: FieldSection
  workPage?: number
  memberPage?: number
}

export function isFieldSection(value: unknown): value is FieldSection {
  return typeof value === 'string' && (FIELD_SECTIONS as readonly string[]).includes(value)
}

function positivePage(value: unknown): number | undefined {
  const page = Number(value)
  return Number.isInteger(page) && page > 1 ? page : undefined
}

/** 学科页的页签与两个分页都写进 URL；无效值静默回到默认。 */
export function parseFieldViewSearch(search: Record<string, unknown>): FieldViewSearch {
  const section =
    isFieldSection(search.section) && search.section !== 'works' ? search.section : undefined
  const workPage = positivePage(search.workPage)
  const memberPage = positivePage(search.memberPage)
  return {
    ...(section ? { section } : {}),
    ...(workPage ? { workPage } : {}),
    ...(memberPage ? { memberPage } : {}),
  }
}

export function buildFieldViewSearch(
  section: FieldSection,
  workPage: number,
  memberPage: number,
): FieldViewSearch {
  return {
    ...(section === 'works' ? {} : { section }),
    ...(workPage > 1 ? { workPage } : {}),
    ...(memberPage > 1 ? { memberPage } : {}),
  }
}
