import { beforeEach, describe, expect, it } from 'vitest'
import { authRedirectSearch, normalizeAuthRedirect } from '@/lib/auth-redirect'
import { stripSearchParamFromLocation } from '@/lib/url'

describe('auth redirect normalization', () => {
  it('keeps internal paths with query and hash', () => {
    expect(normalizeAuthRedirect('/fields/chinese-literature?section=people#top')).toBe(
      '/fields/chinese-literature?section=people#top',
    )
    expect(authRedirectSearch('/catalog/12?page=2')).toEqual({ redirect: '/catalog/12?page=2' })
  })

  it('rejects external, protocol-relative and non-string redirects', () => {
    expect(normalizeAuthRedirect('https://evil.example/steal')).toBeUndefined()
    expect(normalizeAuthRedirect('//evil.example')).toBeUndefined()
    expect(normalizeAuthRedirect('/\\evil.example')).toBeUndefined()
    expect(normalizeAuthRedirect(42)).toBeUndefined()
    expect(authRedirectSearch('https://evil.example')).toBeUndefined()
  })

  it('drops auth pages themselves to avoid a sign-in loop', () => {
    expect(normalizeAuthRedirect('/login?redirect=%2Fme')).toBeUndefined()
    expect(normalizeAuthRedirect('/register/')).toBeUndefined()
    expect(normalizeAuthRedirect('/verify-email?email=a%40b.c')).toBeUndefined()
    expect(normalizeAuthRedirect('/fields/ai')).toBe('/fields/ai')
  })
})

describe('stripSearchParamFromLocation', () => {
  beforeEach(() => {
    window.history.replaceState({ idx: 2 }, '', '/reset-password?token=abc123&redirect=%2Ffields&x=1#form')
  })

  it('removes only the named query param and keeps redirect, other params, hash and history state', () => {
    stripSearchParamFromLocation('token')
    expect(window.location.pathname).toBe('/reset-password')
    expect(window.location.search).toBe('?redirect=%2Ffields&x=1')
    expect(window.location.hash).toBe('#form')
    expect(window.history.state).toEqual({ idx: 2 })
  })

  it('does nothing when the param is absent', () => {
    stripSearchParamFromLocation('email')
    expect(window.location.search).toBe('?token=abc123&redirect=%2Ffields&x=1')
  })
})
