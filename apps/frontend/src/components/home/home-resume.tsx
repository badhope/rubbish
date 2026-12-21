import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useReadingHistory } from '@/hooks/api/use-modules'
import { recordNumber } from '@/lib/evidence'
import { useLang } from '@/lib/i18n'
import { isResumable, percentLabel } from '@/components/catalog/resume-ticket'

/**
 * Strata · the member's first line on the home board: the one work they left half-read.
 * It reads the existing cross-device reading history; nothing new is stored.
 * Shown for the latest unfinished entry with a place past the opening (see isResumable).
 */
/** The half-read entry the home board offers, shared with the board so it can feature a different work. */
export function useResumeEntry(enabled: boolean) {
  const history = useReadingHistory(1, 5, { enabled })
  return history.data?.data.find((item) => isResumable(item.progress_percent, item.completed))
}

export function HomeResume() {
  const en = useLang() === 'en'
  const entry = useResumeEntry(true)
  if (!entry) return null
  const percent = percentLabel(entry.progress_percent ?? 0)
  return (
    <Link
      to="/catalog/$resourceId"
      params={{ resourceId: String(entry.resource_id) }}
      search={{ resume: 1 } as never}
      className="home-resume"
    >
      <span className="home-resume-kicker">{en ? 'Continue reading' : '接着读'}</span>
      <span className="home-resume-title" data-i18n-skip>
        <span className="fig-n">{recordNumber(entry.resource_id)}</span>
        {entry.title}
      </span>
      <span className="home-resume-meter" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
      <span className="home-resume-pct">{en ? `${percent}% read` : `读到 ${percent}%`}</span>
      <ArrowRight className="home-resume-arrow h-5 w-5" aria-hidden="true" />
    </Link>
  )
}
