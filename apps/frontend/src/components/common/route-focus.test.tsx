import { act, render, screen, waitFor } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { RouteFocus } from './route-focus'

/** A small site: a section whose topics live in the address, and a page that takes a moment to load. */
async function open() {
  const root = createRootRoute({ component: () => <><RouteFocus /><main id="main-content" tabIndex={-1}><Outlet /></main></> })
  const section = createRoute({
    getParentRoute: () => root,
    path: '/advances',
    validateSearch: (search: Record<string, unknown>): { topic?: string; page?: number } => search,
    component: function Section() {
      const { topic } = section.useSearch()
      return <><h1>{topic ? `Topic ${topic}` : 'Advances'}</h1><button type="button">Next page</button></>
    },
  })
  const slow = createRoute({
    getParentRoute: () => root,
    path: '/about',
    loader: () => new Promise((done) => { setTimeout(done, 60) }),
    component: () => <h1>Slow page</h1>,
  })
  const router = createRouter({ routeTree: root.addChildren([section, slow]), history: createMemoryHistory({ initialEntries: ['/advances'] }) })
  render(<RouterProvider router={router as never} />)
  await screen.findByRole('heading', { name: 'Advances' })
  return router
}

describe('what a screen reader hears after a move', () => {
  it('is the page that arrived, not the one that was left', async () => {
    const router = await open()
    await act(() => router.navigate({ to: '/about' }))
    await screen.findByRole('heading', { name: 'Slow page' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Slow page'))
    expect(document.activeElement).toBe(document.getElementById('main-content'))
  })

  it('counts a topic as a page, and a page of its list as part of it', async () => {
    const router = await open()
    await act(() => router.navigate({ to: '/advances', search: { topic: 'bias' } }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Topic bias'))
    const button = screen.getByRole('button')
    button.focus()
    await act(() => router.navigate({ to: '/advances', search: { topic: 'bias', page: 2 } }))
    await new Promise((done) => { setTimeout(done, 150) })
    expect(document.activeElement).toBe(button)
  })
})
