// Retain one pending attempt per author in this tab. The draft text never
// goes into the receipt. A new payload or a confirmed success gets a new key.
export function submissionAttempt() {
  let pending: { owner: number; content: string; key: string } | undefined

  return async (owner: number, body: unknown) => {
    const slot = 'si6.submission.pending.' + owner
    const content = JSON.stringify(body)
    let digest: string | undefined
    let key = pending?.owner === owner && pending.content === content ? pending.key : undefined
    try {
      const bytes = new TextEncoder().encode(content)
      const hash = await crypto.subtle.digest('SHA-256', bytes)
      digest = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
      const saved = JSON.parse(sessionStorage.getItem(slot) ?? 'null')
      if (saved?.digest === digest && typeof saved.key === 'string' && /^[a-f0-9]{32}$/.test(saved.key)) {
        key = saved.key
      }
    } catch {
      // Without Web Crypto's digest or storage access, keep the in-memory attempt.
    }
    key ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
    pending = { owner, content, key }
    const receipt = JSON.stringify({ digest, key })
    try {
      if (digest) sessionStorage.setItem(slot, receipt)
    } catch {
      // Safari private windows may block storage.
    }
    return {
      key,
      confirm() {
        if (pending?.key === key) pending = undefined
        try {
          if (sessionStorage.getItem(slot) === receipt) sessionStorage.removeItem(slot)
        } catch {
          // Nothing was persisted.
        }
      },
    }
  }
}
