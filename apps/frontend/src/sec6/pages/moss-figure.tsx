import { useLang } from '@/lib/i18n'

const DAYS = [0, 7, 14, 21]
const GROUPS = [
  { name: 'A', values: [0, 2, 4, 6] },
  { name: 'B', values: [0, 3, 6, 9] },
  { name: 'C', values: [0, 4, 8, 12] },
]
const x = (day: number) => 56 + (day / 21) * 300
const y = (mm: number) => 236 - (mm / 14) * 200

/** Figure 2 of the fictional moss paper, with the point in question ringed so the check takes one look. */
export function MossFigure() {
  const en = useLang() === 'en'
  return (
    <figure className="moss">
      <svg viewBox="0 0 400 280" role="img" aria-labelledby="moss-title moss-desc">
        <title id="moss-title">{en ? 'Figure 2: height of moss over 21 days, groups A, B and C' : '图 2：21 天内 A、B、C 三组苔藓的高度'}</title>
        <desc id="moss-desc">{en
          ? 'Group C is at 8 mm on day 14 and at 12 mm on day 21. Group B is at 6 mm and 9 mm, group A at 4 mm and 6 mm.'
          : 'C 组第 14 天 8 毫米，第 21 天 12 毫米。B 组为 6 和 9 毫米，A 组为 4 和 6 毫米。'}</desc>
        {[0, 4, 8, 12].map((mm) => (
          <g key={mm}><line x1="56" x2="356" y1={y(mm)} y2={y(mm)} className="moss-grid" /><text x="46" y={y(mm) + 4} textAnchor="end">{mm}</text></g>
        ))}
        {DAYS.map((day) => <text key={day} x={x(day)} y="258" textAnchor="middle">{day}</text>)}
        <text x="16" y="26" className="moss-axis">mm</text>
        <text x="384" y="258" textAnchor="middle" className="moss-axis">{en ? 'day' : '天'}</text>
        {GROUPS.map((group) => (
          <g key={group.name} data-group={group.name}>
            <polyline points={group.values.map((mm, i) => `${x(DAYS[i])},${y(mm)}`).join(' ')} />
            {group.values.map((mm, i) => <circle key={i} cx={x(DAYS[i])} cy={y(mm)} r="3.5" />)}
            <text x="366" y={y(group.values[3]) + 4}>{group.name}</text>
          </g>
        ))}
        <circle cx={x(14)} cy={y(8)} r="12" className="moss-ring" />
        <line x1={x(14)} x2={x(14)} y1={y(8) - 12} y2={y(12) + 6} className="moss-ring" />
        <text x={x(14)} y={y(12) - 2} textAnchor="middle" className="moss-mark">{en ? 'day 14: 8 mm' : '第 14 天：8 mm'}</text>
      </svg>
      <figcaption>
        <b>{en ? 'Figure 2.' : '图 2'}</b> {en ? 'Growth under tilted light. Group C averaged ' : '倾斜光照下的生长。第 14 天 C 组平均 '}<mark>12 mm</mark>{en ? ' on day 14.' : '。'}
        <small>{en ? 'Drawn for this prototype. The paper does not exist.' : '为原型绘制，论文是虚构的。'}</small>
      </figcaption>
    </figure>
  )
}
