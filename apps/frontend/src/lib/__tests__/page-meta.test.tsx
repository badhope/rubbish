import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { setLang } from '@/lib/i18n'
import {
  ACCOUNT_PAGE_META,
  FIELD_INDEX_META,
  usePageMeta,
} from '@/lib/page-meta'

function descriptionTag() {
  return document.head.querySelector<HTMLMetaElement>('meta[name="description"]')
}

beforeEach(() => {
  setLang('zh')
})

afterEach(() => {
  descriptionTag()?.remove()
  document.title = ''
})

describe('usePageMeta', () => {
  it('更新已存在的描述，而不是再插一个', () => {
    const existing = document.createElement('meta')
    existing.name = 'description'
    existing.content = '首页描述'
    document.head.appendChild(existing)

    renderHook(() => usePageMeta(ACCOUNT_PAGE_META.login))

    expect(document.title).toBe('登录 — Rubbish')
    const tags = document.head.querySelectorAll('meta[name="description"]')
    expect(tags).toHaveLength(1)
    expect(descriptionTag()?.content).toBe(ACCOUNT_PAGE_META.login.description)
    expect(existing.content).toBe(ACCOUNT_PAGE_META.login.description)
  })

  it('没有描述标签时补一个，并支持切换页面', () => {
    const { rerender } = renderHook(({ meta }) => usePageMeta(meta), {
      initialProps: { meta: FIELD_INDEX_META },
    })

    expect(document.title).toBe(FIELD_INDEX_META.title)
    expect(descriptionTag()?.content).toBe(FIELD_INDEX_META.description)

    rerender({ meta: ACCOUNT_PAGE_META.verifyEmail })
    expect(document.title).toBe('验证邮箱 — Rubbish')
    expect(descriptionTag()?.content).toBe(
      ACCOUNT_PAGE_META.verifyEmail.description,
    )
  })

  it('英文界面使用英文标题与描述', () => {
    setLang('en')
    renderHook(() => usePageMeta(ACCOUNT_PAGE_META.login))
    expect(document.title).toBe('Sign in — Rubbish')
    expect(descriptionTag()?.content).toBe(ACCOUNT_PAGE_META.login.descriptionEn)
  })
})
