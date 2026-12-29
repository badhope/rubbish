import { useLang } from '@/lib/i18n'
import { SiteName } from '@/sec6/site-name'

/**
 * 数据或路由 chunk 还在路上时的页面占位。
 *
 * 保留 index.html 里那枚已经存在的“站名 / 正在打开页面”记号，
 * 下面补三条和正文节奏相近的纸面条；不画转圈，也不占满整屏。
 * 真正的内容一挂载就替换掉它，不会把阅读位置往下推。
 */
export function PageOpening() {
  const en = useLang() === 'en'
  return (
    <div
      className="page-opening page-opening-route"
      role="status"
      aria-live="polite"
      data-i18n-skip
    >
      <div className="page-opening-inner">
        <div className="page-opening-orbit" aria-hidden="true">
          <span className="page-opening-ring page-opening-ring--a" />
          <span className="page-opening-ring page-opening-ring--b" />
          <span className="page-opening-ring page-opening-ring--c" />
          <i className="page-opening-core" />
        </div>
        <div className="page-opening-line">
          <span className="page-opening-name" aria-hidden="true"><SiteName en={en} /></span>
          <span>{en ? 'Opening page…' : '正在打开页面…'}</span>
        </div>
        <div className="page-opening-skeleton" aria-hidden="true">
          <span className="skeleton-shimmer page-opening-bar page-opening-bar-title" />
          <span className="skeleton-shimmer page-opening-bar" />
          <span className="skeleton-shimmer page-opening-bar page-opening-bar-short" />
        </div>
      </div>
    </div>
  )
}
