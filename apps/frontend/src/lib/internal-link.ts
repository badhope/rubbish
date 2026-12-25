export interface InternalLinkParts {
  to: string
  search?: Record<string, string>
  hash?: string
}

/** Split a site-relative href like `/forum?sort=latest#top` into TanStack Link props. */
export function parseInternalLink(href: string): InternalLinkParts {
  const hashAt = href.indexOf('#')
  const hash = hashAt >= 0 ? href.slice(hashAt + 1) : ''
  const beforeHash = hashAt >= 0 ? href.slice(0, hashAt) : href
  const queryAt = beforeHash.indexOf('?')
  const pathname = (queryAt >= 0 ? beforeHash.slice(0, queryAt) : beforeHash) || '/'
  const query = queryAt >= 0 ? beforeHash.slice(queryAt + 1) : ''
  const search = Object.fromEntries(new URLSearchParams(query))
  return {
    to: pathname,
    ...(Object.keys(search).length ? { search } : {}),
    ...(hash ? { hash } : {}),
  }
}
