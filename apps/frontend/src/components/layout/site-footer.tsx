import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Star } from 'lucide-react'
import { FeedbackLink } from '@/sec6/shell/site-links'
import { NAME_SHORT, siteName } from '@/sec6/name'
import { SECTIONS } from '@/sec6/sections'
import { NameLockup } from '@/sec6/site-name'
import { useAuth } from '@/hooks/use-auth'
import { SiteMark } from '@/components/layout/site-mark'
import { Button } from '@/components/ui/button'
import { setLang, useLang } from '@/lib/i18n'

const REPO_URL = 'https://github.com/badhope/rubbish'

/** Every destination the earlier footer had is still here; the six sections and the closing name are new. */
export function SiteFooter({ compact = false }: { compact?: boolean }) {
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()

  return (
    <footer className="site-footer board" data-compact={compact ? '' : undefined} data-i18n-skip>
      <div className="footer-in">
        <div className="footer-star">
          <div>
            <p><Star className="h-4 w-4" aria-hidden="true" />{en ? 'If this place still deserves another issue, give it a star.' : '如果这里还值得再办一版，去给仓库点个 Star。'}</p>
            <small>{en
              ? 'A star is a signpost for the next reader. It is not registered here, not converted into XP, and never swapped. Just open the repo and decide for yourself.'
              : '一个 Star 是给下一个读者的路标。这里不登记、不返经验，也不做互换；打开仓库，自己判断就好。'}</small>
          </div>
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <a href={REPO_URL} target="_blank" rel="noreferrer">{en ? 'Open repo' : '去 GitHub'}<ArrowUpRight className="h-3.5 w-3.5" /></a>
          </Button>
        </div>

        <div className="footer-groups">
          <nav aria-label={en ? 'Sections' : '栏目'}>
            <h2>{en ? 'Sections' : '六个栏目'}</h2>
            <ul>
              {SECTIONS.map((section) => (
                <li key={section.key}>
                  <Link to={section.to} activeOptions={{ exact: true, includeSearch: false }}>{en ? section.en : section.zh}{!en && <span lang="en">{section.en}</span>}</Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label={en ? 'Around the site' : '走走'} className="footer-wide">
            <h2>{en ? 'Around the site' : '走走'}</h2>
            <ul>
              <li><Link to="/catalog" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Works' : '作品'}</Link></li>
              <li><Link to="/issues" activeOptions={{ exact: true }}>{en ? 'Collections' : '合集'}</Link></li>
              <li><Link to="/issues" search={{ tab: 'reader' }} activeOptions={{ exact: true }}>{en ? 'Reading lists' : '读者书单'}</Link></li>
              <li><Link to="/tags">{en ? 'Tags' : '标签与归档'}</Link></li>
              <li><Link to="/search">{en ? 'Search' : '站内搜索'}</Link></li>
              <li><Link to="/forum" activeOptions={{ exact: true }}>{en ? 'Discussions' : '讨论'}</Link></li>
              <li><Link to="/forum" search={{ kind: 'question' }} activeOptions={{ exact: true }}>{en ? 'Questions' : '问答'}</Link></li>
              <li><Link to="/thoughts">{en ? 'Thoughts' : '短想'}</Link></li>
              <li><Link to="/explore">{en ? 'Activity' : '动态与热榜'}</Link></li>
              <li><Link to="/books">{en ? 'Books' : '书库'}</Link></li>
              <li><Link to="/toolbox" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Toolbox' : '工具库'}</Link></li>
              <li><Link to="/practice">{en ? 'Practice' : '刷题'}</Link></li>
              <li><Link to="/toolbox/academic" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Nailong’s Assistant' : '奶龙的助手'}</Link></li>
              <li><Link to="/clients">{en ? 'Download & connect' : '下载与接入'}</Link></li>
            </ul>
          </nav>
          <nav aria-label={en ? 'Rules and contact' : '规则与联系'}>
            <h2>{en ? 'About and rules' : '关于与规则'}</h2>
            <ul>
              <li><Link to="/about" activeOptions={{ exact: true }}>{en ? 'About us' : '关于我们'}</Link></li>
              <li><Link to="/guidelines" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Platform guidelines' : '平台指南'}</Link></li>
              <li><Link to="/guide" search={{ tab: 'start' }} activeOptions={{ exact: true }}>{en ? 'Help' : '使用帮助'}</Link></li>
              <li><Link to="/guide" search={{ tab: 'policies' }} activeOptions={{ exact: true }}>{en ? 'Boundaries' : '边界与处理'}</Link></li>
              <li><Link to="/privacy">{en ? 'Privacy and terms' : '隐私与用户协议'}</Link></li>
              <li><Link to="/accessibility">{en ? 'Accessibility' : '可访问性'}</Link></li>
              <li><Link to="/status">{en ? 'Status' : '站点状态'}</Link></li>
              {!isAuthenticated && <li><Link to="/register" preload={false} reloadDocument>{en ? 'Join' : '注册'}</Link></li>}
              <li><FeedbackLink /></li>
              <li><a href="mailto:info@rubbishasci.cn">info@rubbishasci.cn</a></li>
            </ul>
          </nav>
        </div>
      </div>

      <div className="footer-close">
        <div className="footer-base">
          <span><SiteMark className="h-5 w-5" />{`© ${new Date().getFullYear()} ${siteName(en)} · ${NAME_SHORT}`}</span>
          <span className="footer-lang">
            <button type="button" aria-pressed={!en} onClick={() => setLang('zh')} lang="zh-CN">中文</button>
            <span aria-hidden="true">/</span>
            <button type="button" aria-pressed={en} onClick={() => setLang('en')} lang="en">English</button>
          </span>
        </div>
        <p className="footer-name"><NameLockup en={en} /></p>
      </div>
    </footer>
  )
}