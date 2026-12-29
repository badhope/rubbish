import { fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ReadingPrefsControls, useReadingPrefs } from '@/components/common/manuscript-reading-prefs'

function Probe() {
  const { prefs } = useReadingPrefs()
  return <output data-testid="probe">{`${prefs.fontScale}/${prefs.lineHeight}/${prefs.serif}/${prefs.width}`}</output>
}

describe('ReadingPrefsControls', () => {
  afterEach(() => {
    localStorage.removeItem('rubbish.reading-prefs')
  })

  it('syncs font size across every reader of the shared preference store', () => {
    const { getByRole, getByTestId, getByText } = render(
      <>
        <ReadingPrefsControls />
        <Probe />
      </>,
    )
    const before = Number(getByTestId('probe').textContent?.split('/')[0])
    fireEvent.click(getByRole('button', { name: /增大字号|Larger text/ }))
    const after = Number(getByTestId('probe').textContent?.split('/')[0])
    expect(after).toBeCloseTo(before + 0.08, 2)
    expect(getByText(`${Math.round(after * 100)}%`)).toBeTruthy()
    expect(JSON.parse(localStorage.getItem('rubbish.reading-prefs') ?? '{}').fontScale).toBeCloseTo(after, 2)
    fireEvent.click(getByRole('button', { name: /减小字号|Smaller text/ }))
    expect(Number(getByTestId('probe').textContent?.split('/')[0])).toBeCloseTo(before, 2)
  })

  it('cycles the reading width and resets every reading preference to defaults', () => {
    const { getByRole, getByTestId } = render(
      <>
        <ReadingPrefsControls />
        <Probe />
      </>,
    )
    const before = getByTestId('probe').textContent?.split('/')[3]
    fireEvent.click(getByRole('button', { name: /版心|Width/ }))
    const after = getByTestId('probe').textContent?.split('/')[3]
    expect(after).not.toBe(before)
    expect(JSON.parse(localStorage.getItem('rubbish.reading-prefs') ?? '{}').width).toBe(after)
    fireEvent.click(getByRole('button', { name: /增大字号|Larger text/ }))
    fireEvent.click(getByRole('button', { name: /重置|Reset/ }))
    expect(getByTestId('probe').textContent).toBe('1/1.85/false/standard')
    expect(localStorage.getItem('rubbish.reading-prefs')).toBeNull()
  })
})
