import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { coverImageSrcSet } from '@/lib/cover-image'
import type { SectionKey } from './sections'
import type { LatestItem } from './use-stories'

/** One link for every kind of story, always to the item's own page. */
export function StoryLink({ item, className, children }: { item: Pick<LatestItem, 'kind' | 'id'>; className?: string; children: ReactNode }) {
  if (item.kind === 'work') return <Link to="/catalog/$resourceId" params={{ resourceId: item.id }} className={className}>{children}</Link>
  if (item.kind === 'topic') return <Link to="/forum/$topicId" params={{ topicId: item.id }} className={className}>{children}</Link>
  return <Link to="/inquiry/$concernId" params={{ concernId: item.id }} className={className}>{children}</Link>
}

/**
 * A 16:9 picture. When a story has no cover, or the cover fails to load, the section's own knot takes its
 * place, so a missing file never leaves a hole or a broken-image mark. Titles carry the meaning, so alt is empty.
 */
export function StoryPicture({ src, section, sizes = '(max-width: 767px) 100vw, 400px', priority = false, className }: {
  src: string | null | undefined; section: SectionKey; sizes?: string; priority?: boolean; className?: string
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const real = src && failed !== src ? src : null
  return (
    <span className={cn('story-picture', !real && 'story-knot', className)} data-hue={real ? undefined : section}>
      <img
        src={real ?? `/sec6/${section}.webp`}
        srcSet={real ? coverImageSrcSet(real) : undefined}
        sizes={real ? sizes : undefined}
        alt=""
        width={1600}
        height={900}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        onError={real ? () => setFailed(real) : undefined}
      />
    </span>
  )
}
