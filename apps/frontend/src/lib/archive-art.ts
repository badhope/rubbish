import { departmentOfWork, type ClassifiableWork, type DepartmentSlug } from '@/lib/departments'

/**
 * 由设计稿插画整理的档案封面池（12 张，每部两枚）。
 * 卡片默认用这套统一画风的档案插画，避免真实文章里随机图库照片把整站拉回“信息流”质感。
 */
const COVER_POOL: Record<DepartmentSlug, [string, string]> = {
  frontier: ['/archive/cover-01.webp', '/archive/cover-09.webp'],
  strategy: ['/archive/cover-06.webp', '/archive/cover-07.webp'],
  field: ['/archive/cover-04.webp', '/archive/cover-10.webp'],
  paranormal: ['/archive/cover-03.webp', '/archive/cover-12.webp'],
  special: ['/archive/cover-02.webp', '/archive/cover-05.webp'],
  machines: ['/archive/cover-08.webp', '/archive/cover-11.webp'],
}

export function archiveCoverFor(work: Pick<ClassifiableWork, 'id' | 'title' | 'short_title' | 'abstract' | 'discipline' | 'tags' | 'track' | 'content_track' | 'content_genre'>): string {
  const dept = departmentOfWork(work)
  const pair = COVER_POOL[dept]
  // 同一部门内按作品 id 稳定分流到两张插画，列表里不会连续重复同一张封面。
  return pair[Math.abs(Number(work.id) || 0) % 2]
}

export function departmentArtFor(slug: DepartmentSlug): string {
  return COVER_POOL[slug][0]
}

export const ARCHIVE_COVERS = Object.values(COVER_POOL).flat()
