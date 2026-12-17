const CURRENTS = [
  {
    d: 'M 24 -40 C 96 110, -20 240, 56 390 S 118 620, 40 940',
    duration: '26s',
    delay: '-2s',
  },
  {
    d: 'M 76 -30 C 14 140, 108 300, 46 460 S 0 700, 86 930',
    duration: '34s',
    delay: '-14s',
  },
  {
    d: 'M -10 160 C 64 220, 96 300, 48 398 S 10 560, 70 650',
    duration: '29s',
    delay: '-8s',
  },
  {
    d: 'M 104 520 C 156 596, 142 710, 84 768 S 34 842, 70 920',
    duration: '38s',
    delay: '-20s',
  },
]

function RailGlyph({ side }: { side: 'left' | 'right' }) {
  return (
    <div className={`ink-rail ink-rail-${side}`} aria-hidden="true">
      <svg
        className="ink-rail-glyph"
        viewBox="0 0 260 900"
        preserveAspectRatio="xMinYMid slice"
        focusable="false"
      >
        <g className="ink-orbit ink-orbit-a">
          <circle cx="34" cy="236" r="102" />
          <circle cx="34" cy="236" r="68" />
          <circle className="ink-star" cx="34" cy="134" r="4" />
          <circle className="ink-node" cx="136" cy="236" r="2.4" />
        </g>
        <g className="ink-orbit ink-orbit-b">
          <circle cx="40" cy="700" r="124" />
          <circle cx="40" cy="700" r="86" />
          <circle className="ink-star" cx="40" cy="576" r="3.4" />
          <circle className="ink-node" cx="164" cy="700" r="2.2" />
        </g>
        <g className="ink-constellation">
          <path d="M 36 438 L 108 422 L 122 486 L 58 540 L 24 492 Z" />
          <circle cx="36" cy="438" r="2.6" />
          <circle cx="108" cy="422" r="2.4" />
          <circle cx="122" cy="486" r="2.4" />
          <circle cx="58" cy="540" r="2.8" />
          <circle cx="24" cy="492" r="2.2" />
        </g>
        {CURRENTS.map((current, index) => (
          <g key={current.d}>
            <path
              className={`ink-current-base ink-current-tone-${index + 1}`}
              d={current.d}
            />
            <path
              className={`ink-current-flow ink-current-tone-${index + 1}`}
              d={current.d}
              pathLength={1000}
              style={{
                animationDuration: current.duration,
                animationDelay: current.delay,
              }}
            />
          </g>
        ))}
      </svg>
    </div>
  )
}

/**
 * 纸面页边的墨流与轨道：只固定在左右留白里，中央正文区域由
 * `.app-ground-art` 的遮罩整体裁掉；窄屏不渲染，避免压住文字。
 */
export function InkCurrents() {
  return (
    <>
      <RailGlyph side="left" />
      <RailGlyph side="right" />
    </>
  )
}
