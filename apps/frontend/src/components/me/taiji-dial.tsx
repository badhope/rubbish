import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'

/** 读写太极盘：点一下翻转阴阳，显示当前朝向对应的真实数据，并直达读或写。 */
export function TaijiDial({
  readsLabel,
  publishedLabel,
}: {
  readsLabel: string
  publishedLabel: string
}) {
  const [rotation, setRotation] = useState(0)
  const facingRead = Math.round(rotation / 180) % 2 === 0
  const readSide = '读'

  return (
    <div className="taiji-panel">
      <div className="taiji-stage">
        <span className="taiji-orbit" aria-hidden="true" />
        <button
          type="button"
          className="taiji-disc"
          style={{ transform: `rotate(${rotation}deg)` }}
          onClick={() => setRotation((value) => value + 180)}
          aria-label={`翻转读写太极盘，当前朝向：${facingRead ? readSide : '写'}`}
          title="点一下翻面"
        >
          <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
            <circle cx="100" cy="100" r="92" className="taiji-rim" />
            <path
              className="taiji-yin"
              d="M100 24 a76 76 0 0 1 0 152 a38 38 0 0 1 0 -76 a38 38 0 0 0 0 -76 Z"
            />
            <circle cx="100" cy="62" r="8" className="taiji-dot taiji-dot-paper" />
            <circle cx="100" cy="138" r="8" className="taiji-dot taiji-dot-ink" />
            <circle cx="100" cy="100" r="96" className="taiji-outer" />
          </svg>
        </button>
        <span className="taiji-pointer" aria-hidden="true" />
        <span className="taiji-char taiji-char-read" data-active={facingRead ? 'true' : 'false'}>
          读
        </span>
        <span className="taiji-char taiji-char-write" data-active={!facingRead ? 'true' : 'false'}>
          写
        </span>
      </div>

      <div className="taiji-readout" aria-live="polite">
        <span>{facingRead ? '朝向 · 读' : '朝向 · 写'}</span>
        <strong>{facingRead ? readsLabel : publishedLabel}</strong>
        <small>{facingRead ? '累计阅读' : '已公开作品'}</small>
      </div>

      <div className="taiji-links">
        <Link to="/catalog" className="taiji-link">
          去读作品 <ArrowUpRight aria-hidden="true" />
        </Link>
        <Link to="/write" className="taiji-link taiji-link-solid">
          写新作品 <ArrowUpRight aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}
