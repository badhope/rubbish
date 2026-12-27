import { useEffect } from 'react'
import { clampPageNumber } from '@/lib/page-clamp'

/** Pull the page back when the last row of a page was removed or a filter shrank the list. */
export function useClampPage(
  page: number,
  totalPages: number | undefined,
  setPage: (next: number) => void,
) {
  const clamped = clampPageNumber(page, totalPages)
  useEffect(() => {
    if (clamped !== page) setPage(clamped)
  }, [clamped, page, setPage])
}
