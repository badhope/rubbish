const CURRENTS = [
  'M-140 716 C 170 560, 360 792, 640 668 S 1120 506, 1580 684',
  'M-160 792 C 190 652, 430 858, 710 748 S 1160 602, 1600 768',
  'M-120 626 C 160 502, 330 676, 572 588 S 1020 458, 1540 604',
  'M240 942 C 520 812, 760 982, 1010 866 S 1390 792, 1620 884',
]

/** 纸面底上的缓慢墨流与几何轨道：只铺在留白与页缘，不抢正文。 */
export function InkCurrents() {
  return (
    <svg
      className="ink-currents"
      viewBox="0 0 1440 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g className="ink-orbit ink-orbit-a">
        <circle cx="1210" cy="202" r="182" />
        <circle cx="1210" cy="202" r="130" />
        <circle cx="1210" cy="202" r="5" className="ink-star" />
      </g>
      <g className="ink-orbit ink-orbit-b">
        <circle cx="152" cy="706" r="214" />
        <circle cx="152" cy="706" r="154" />
        <circle cx="152" cy="706" r="4" className="ink-star" />
      </g>
      <g className="ink-constellation">
        <path d="M1128 448 L1198 406 L1266 442 L1240 520 L1162 516 Z" />
        <circle cx="1128" cy="448" r="3" />
        <circle cx="1198" cy="406" r="3" />
        <circle cx="1266" cy="442" r="3" />
        <circle cx="1240" cy="520" r="3" />
        <circle cx="1162" cy="516" r="3" />
      </g>
      {CURRENTS.map((d, index) => (
        <path
          key={index}
          className={`ink-current ink-current-${index + 1}`}
          d={d}
        />
      ))}
    </svg>
  )
}
