import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, CheckCircle2, Clock3, FileText, PenLine } from 'lucide-react'
import type { MeWorkStats } from '@/hooks/api/use-modules'

type StageKey = 'draft' | 'under_review' | 'revision' | 'published'

interface StageMeta {
  key: StageKey
  step: string
  label: string
  hint: string
  action: string
  icon: typeof FileText
}

const STAGES: readonly StageMeta[] = [
  {
    key: 'draft',
    step: '第一站',
    label: '草稿',
    hint: '存在发文向导里，还没投出去。',
    action: '去写',
    icon: FileText,
  },
  {
    key: 'under_review',
    step: '第二站',
    label: '审核中',
    hint: '初筛、互评或重交，都在这一段路上。',
    action: '看进度',
    icon: Clock3,
  },
  {
    key: 'revision',
    step: '第三站',
    label: '待修改',
    hint: '按意见改完、逐条回应，再重交。',
    action: '去修改',
    icon: PenLine,
  },
  {
    key: 'published',
    step: '第四站',
    label: '已公开',
    hint: '作品进入内容库，可被检索和阅读。',
    action: '看作品',
    icon: CheckCircle2,
  },
] as const

function StageLink({
  stage,
  username,
  className,
  children,
  onFocus,
  onMouseEnter,
}: {
  stage: StageMeta
  username?: string
  className: string
  children: ReactNode
  onFocus: () => void
  onMouseEnter: () => void
}) {
  // The stage copy is interface text; the i18n runtime skips links to /u/ (names) unless told otherwise.
  const common = { className, onFocus, onMouseEnter, 'data-stage': stage.key, 'data-i18n-allow': '' }
  switch (stage.key) {
    case 'draft':
      return (
        <Link to="/write" {...common}>
          {children}
        </Link>
      )
    case 'under_review':
      return (
        <Link to="/studio/works" search={{ status: 'reviewing' }} {...common}>
          {children}
        </Link>
      )
    case 'revision':
      return (
        <Link to="/studio/works" search={{ status: 'needs_revision' }} {...common}>
          {children}
        </Link>
      )
    case 'published':
      if (!username) return <span {...common} aria-disabled="true">{children}</span>
      return (
        <Link to="/u/$username" params={{ username }} {...common}>
          {children}
        </Link>
      )
  }
}

function StageCount({ value }: { value?: number }) {
  return value === undefined ? <>—</> : <>{value}</>
}

/**
 * 创作进度不再是一排静态数字，而是一条四站的“创作驿道”：
 * 墨线把草稿、审核、修改、公开串起来，指向或聚焦某一站时，
 * 下方卷轴显示这一站做什么、该往哪走；点击直接进入对应列表。
 */
export function CreationTrail({ counts, username }: { counts?: MeWorkStats; username?: string }) {
  const [active, setActive] = useState(0)
  const current = STAGES[active] ?? STAGES[0]
  const CurrentIcon = current.icon

  return (
    <div className="creation-trail" data-active-stage={current.key}>
      <div className="creation-trail-track">
        <svg className="creation-trail-ink" viewBox="0 0 800 120" preserveAspectRatio="none" aria-hidden="true">
          <path
            className="creation-trail-path"
            d="M 96 62 C 190 14, 230 106, 296 58 S 404 16, 500 62 S 610 108, 704 58"
          />
          <path
            className="creation-trail-path creation-trail-path-dash"
            d="M 96 62 C 190 14, 230 106, 296 58 S 404 16, 500 62 S 610 108, 704 58"
          />
        </svg>
        {STAGES.map((stage, index) => {
          const Icon = stage.icon
          const value = counts?.[stage.key]
          const isActive = index === active
          return (
            <StageLink
              key={stage.key}
              stage={stage}
              username={username}
              className="creation-trail-stop"
              onFocus={() => setActive(index)}
              onMouseEnter={() => setActive(index)}
            >
              <span className="creation-trail-node" data-active={isActive || undefined}>
                <span className="creation-trail-node-ring" aria-hidden="true" />
                <Icon className="creation-trail-icon" aria-hidden="true" />
                <strong><StageCount value={value} /></strong>
              </span>
              <span className="creation-trail-stop-copy">
                <span className="creation-trail-step">{stage.step}</span>
                <span className="creation-trail-label">{stage.label}</span>
                <span className="creation-trail-mobile-hint">{stage.hint}</span>
              </span>
            </StageLink>
          )
        })}
      </div>

      <div className="creation-trail-readout" aria-live="polite">
        <span className="creation-trail-readout-icon" aria-hidden="true">
          <CurrentIcon />
        </span>
        <span className="creation-trail-readout-copy">
          <span className="creation-trail-readout-kicker">{current.step} · {current.label}</span>
          <span className="creation-trail-readout-hint">{current.hint}</span>
        </span>
        <span className="creation-trail-readout-action">
          {current.action}
          <ArrowRight aria-hidden="true" />
        </span>
      </div>
    </div>
  )
}
