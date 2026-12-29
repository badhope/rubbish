import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PageHeader } from '@/components/common/page-header'
import { Masthead, MastheadFrame, NestedPage, mastheadLayout } from '@/components/layout/masthead'

describe('page heading', () => {
  it('goes to the board above the page and is the only h1', () => {
    const { container } = render(
      <MastheadFrame><NestedPage><PageHeader title="成员管理" /></NestedPage><Masthead title="管理后台" /></MastheadFrame>,
    )
    expect(container.querySelector('.masthead-slot h1')?.textContent).toBe('管理后台')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('成员管理')
  })

  it('still shows without a frame', () => {
    render(<PageHeader title="指南" description="先走三步" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('指南')
    expect(screen.getByText('先走三步')).toBeInTheDocument()
  })
})

describe('masthead layout', () => {
  it('keeps the ink cover only for the home page', () => {
    expect(mastheadLayout('/')).toMatchObject({ tone: 'ink', section: 'home', folio: '' })
    expect(mastheadLayout('/forum')).toMatchObject({ tone: 'commons', section: 'forum', folio: '02' })
  })

  it('uses archive mastheads for collections and drops the folio on detail pages', () => {
    expect(mastheadLayout('/toolbox')).toMatchObject({ tone: 'archive', section: 'toolbox', folio: '01' })
    expect(mastheadLayout('/books/yongle-dadian')).toMatchObject({ tone: 'archive', section: 'books', folio: '' })
    expect(mastheadLayout('/atlas')).toMatchObject({ tone: 'archive', section: 'atlas', folio: '01' })
  })

  it('uses the compact ledger masthead in studio and admin', () => {
    expect(mastheadLayout('/studio/works')).toMatchObject({ tone: 'ledger', section: 'studio', folio: '03' })
    expect(mastheadLayout('/admin/content')).toMatchObject({ tone: 'ledger', section: 'admin', folio: '03' })
  })
})
