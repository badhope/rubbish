import { cn } from '@/lib/utils'
import { NAME_EN_LINES, NAME_ZH } from './name'

/** The name in running text. The English one can only break before "Sec.6". */
export function SiteName({ en, className }: { en: boolean; className?: string }) {
  return en ? (
    <span className={cn('site-name', className)} lang="en">
      <span>{NAME_EN_LINES[0]}</span> <span>{NAME_EN_LINES[1]}</span>
    </span>
  ) : (
    <span className={cn('site-name', className)} lang="zh-CN">{NAME_ZH}</span>
  )
}

/**
 * The name at display size, set to one measure (--name-w): four characters in Chinese; in English two lines of
 * the same width, so nothing is shortened and "Sec.6" becomes the large shape. It stays ordinary text, and it
 * reads and copies as the full name.
 */
export function NameLockup({ en }: { en: boolean }) {
  return <SiteName en={en} className="name-lockup" />
}
