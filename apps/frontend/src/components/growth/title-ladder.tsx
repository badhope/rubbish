import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'

import { ACTIVITY_BANDS } from '@/lib/activity-levels'
import { LEVEL_COPY, titleLine, titleText } from '@/lib/growth'

/**
 * 十档称号不再铺成十张一样的卡片，而是一张「步步升高」的刻度桌：
 * 每一档是一根从同一桌沿长出来的立柱，越往后越高；点任意一档，
 * 下方只展开这一档的说明与你的进度。手机上也不必滚过十张同构卡片。
 */
export function TitleLadder({
  lang,
  xp,
  currentLevel,
  authenticated,
}: {
  lang: 'zh' | 'en'
  xp: number
  currentLevel: number
  authenticated: boolean
}) {
  const en = lang === 'en'
  const [selected, setSelected] = useState(currentLevel)
  const stepRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    setSelected(currentLevel)
  }, [currentLevel])

  const row = LEVEL_COPY.find((item) => item.level === selected) ?? LEVEL_COPY[0]
  const band = ACTIVITY_BANDS.find((item) => item.level === row.level)!
  const nextBand = ACTIVITY_BANDS.find((item) => item.level === row.level + 1) ?? null
  const passed = row.level < currentLevel
  const isCurrent = row.level === currentLevel
  const gap = Math.max(0, band.floor - xp)
  const isTop = row.level === LEVEL_COPY.length

  const bandProgress = (() => {
    if (!nextBand || !isCurrent || !authenticated) return isTop ? 1 : 0
    return Math.max(0, Math.min(1, (xp - band.floor) / Math.max(1, nextBand.floor - band.floor)))
  })()

  const stateFor = (level: number) =>
    level === currentLevel ? 'current' : level < currentLevel ? 'passed' : 'future'

  const statusLabel = authenticated
    ? isCurrent
      ? en
        ? 'You are here'
        : '你在这里'
      : passed
        ? en
          ? 'Passed'
          : '已走过这一档'
        : en
          ? `${gap} XP to go`
          : `还差 ${gap} 经验`
    : isCurrent
      ? en
        ? 'Starting line'
        : '起点'
      : en
        ? `Needs ${band.floor} XP`
        : `需 ${band.floor} 经验`

  const onStepKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIndex = Math.max(0, Math.min(LEVEL_COPY.length - 1, index + delta))
    setSelected(nextIndex + 1)
    stepRefs.current[nextIndex]?.focus()
  }

  return (
    <div className="title-ladder">
      <div
        className="title-ladder-track"
        role="group"
        aria-label={en ? 'Ten title bands' : '十个称号档位'}
      >
        {LEVEL_COPY.map((item, index) => {
          const itemBand = ACTIVITY_BANDS.find((b) => b.level === item.level)!
          const state = stateFor(item.level)
          const active = item.level === selected
          const style = {
            '--lift': `${16 + index * 8.5}px`,
            '--ladder-delay': `${index * 34}ms`,
          } as CSSProperties
          return (
            <button
              key={item.level}
              ref={(el) => {
                stepRefs.current[index] = el
              }}
              type="button"
              className="title-ladder-step"
              data-state={state}
              data-selected={active || undefined}
              aria-pressed={active}
              aria-label={`${String(item.level).padStart(2, '0')} ${titleText(item.key, lang)} · ${itemBand.floor}+ ${en ? 'XP' : '经验'}`}
              onClick={() => setSelected(item.level)}
              onKeyDown={(event) => onStepKeyDown(event, index)}
              style={style}
            >
              <span className="title-ladder-step-dot">{String(item.level).padStart(2, '0')}</span>
              <span className="title-ladder-step-stem" aria-hidden="true" />
              <span className="title-ladder-step-floor">{itemBand.floor}</span>
            </button>
          )
        })}
      </div>

      <div
        className="title-ladder-detail"
        data-state={isCurrent ? 'current' : passed ? 'passed' : 'future'}
        role="region"
        aria-live="polite"
      >
        <div className="title-ladder-detail-main">
          <p className="title-ladder-detail-kicker">
            {en ? `Band ${String(row.level).padStart(2, '0')} / 10` : `第 ${String(row.level).padStart(2, '0')} 档 · 共十档`}
            <span>{itemBandText(band.floor, en)}</span>
          </p>
          <div className="title-ladder-detail-head">
            <h3>{titleText(row.key, lang)}</h3>
            <span className="title-ladder-detail-status" data-state={isCurrent ? 'current' : passed ? 'passed' : 'future'}>
              {statusLabel}
            </span>
          </div>
          <p className="title-ladder-detail-line">{titleLine(row.key, lang)}</p>
          <p className="title-ladder-detail-short">{en ? row.shortEn : row.short}</p>
        </div>
        <div className="title-ladder-detail-side">
          {isCurrent && authenticated && nextBand ? (
            <>
              <div className="title-ladder-progress-head">
                <span>{en ? 'This band' : '本档进度'}</span>
                <strong>{Math.round(bandProgress * 100)}%</strong>
              </div>
              <div className="title-ladder-progress" aria-hidden="true">
                <span style={{ width: `${Math.round(bandProgress * 100)}%` }} />
              </div>
              <p className="title-ladder-progress-note">
                {en
                  ? `${Math.max(0, nextBand.floor - xp)} XP to next band (${nextBand.floor})`
                  : `到 ${nextBand.floor} 经验升下一档，还差 ${Math.max(0, nextBand.floor - xp)}`}
              </p>
            </>
          ) : (
            <p className="title-ladder-detail-note">
              {isTop
                ? en
                  ? 'The last band. There is nothing above it to chase.'
                  : '这是最高一档，上面没有需要再追的门槛。'
                : authenticated && !isCurrent
                  ? passed
                    ? en
                      ? 'Already behind you; your record is cumulative.'
                      : '这一档已经走过，经验只累计，不会倒退。'
                    : en
                      ? `Reach ${band.floor} XP to stand here.`
                      : `累计到 ${band.floor} 经验，就会走到这里。`
                  : en
                    ? 'Sign in to place your own marker on this ladder.'
                    : '登录后，这排刻度上会标出你当前站的位置。'}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function itemBandText(floor: number, en: boolean) {
  return en ? `${floor}+ XP` : `${floor}+ 经验`
}