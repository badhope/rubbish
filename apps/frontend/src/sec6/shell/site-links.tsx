import { Link, useLocation } from '@tanstack/react-router'
import { MoreHorizontal } from 'lucide-react'
import { SiteMark } from '@/components/layout/site-mark'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAuth } from '@/hooks/use-auth'
import { useLang } from '@/lib/i18n'
import { siteName } from '@/sec6/name'
import { SiteName } from '@/sec6/site-name'
import { openFeedback } from './feedback'

/** The mark and the name, always the way home. */
export function Brand() {
  const en = useLang() === 'en'
  return (
    <Link to="/" id="site-brand-link" className="site-brand" aria-label={en ? `${siteName(true)} home` : `${siteName(false)}首页`} data-i18n-skip>
      <SiteMark />
      <SiteName en={en} />
    </Link>
  )
}

/** Beside the brand: the two editorial pages. */
export function BrandLinks() {
  const en = useLang() === 'en'
  return (
    <nav className="brand-links" aria-label={en ? 'About the site' : '关于本站'} data-i18n-skip>
      <Link to="/about" activeOptions={{ exact: true }}>{en ? 'About us' : '关于我们'}</Link>
      <Link to="/guidelines" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Platform guidelines' : '平台指南'}</Link>
    </nav>
  )
}

/** Signed in, Feedback opens the existing form over the page. Signed out, it goes to the public wall. */
export function FeedbackLink({ className, onClick }: { className?: string; onClick?: () => void }) {
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()
  const label = en ? 'Feedback' : '反馈'
  return isAuthenticated ? (
    <button type="button" className={className} data-testid="feedback-launcher" onClick={() => { onClick?.(); openFeedback() }}>{label}</button>
  ) : (
    <Link to="/forum" search={{ view: 'feedback' }} activeOptions={{ exact: true }} className={className} onClick={onClick}>{label}</Link>
  )
}

/** The right-hand side of the header, before search and the account. */
export function UtilityLinks() {
  const en = useLang() === 'en'
  return (
    <nav className="utility-links" aria-label={en ? 'Tools and help' : '工具与帮助'} data-i18n-skip>
      <span className="utility-pair">
        <Link to="/toolbox" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Tools' : '工具'}</Link>
        <span aria-hidden="true">/</span>
        <Link to="/books" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Books' : '书库'}</Link>
      </span>
      <Link className="utility-wide" to="/accessibility" activeOptions={{ exact: true }}>{en ? 'Accessibility' : '可访问性'}</Link>
      <Link className="utility-wide" to="/privacy" activeOptions={{ exact: true, includeSearch: false }}>{en ? 'Privacy policy' : '隐私政策'}</Link>
      <FeedbackLink className="utility-wide" />
    </nav>
  )
}

/** Everything the bar has no room for at this width, and the pages it never lists. */
export function MoreLinks() {
  const en = useLang() === 'en'
  const { isAuthenticated } = useAuth()
  const href = useLocation({ select: (location) => location.href })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={en ? 'More pages' : '更多页面'}>
          <MoreHorizontal className="h-[18px] w-[18px]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48" data-i18n-skip>
        <DropdownMenuItem asChild className="more-narrow"><Link to="/about">{en ? 'About us' : '关于我们'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild className="more-narrow"><Link to="/guidelines">{en ? 'Platform guidelines' : '平台指南'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild className="more-medium"><Link to="/accessibility">{en ? 'Accessibility' : '可访问性'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild className="more-medium"><Link to="/privacy">{en ? 'Privacy policy' : '隐私政策'}</Link></DropdownMenuItem>
        {isAuthenticated
          ? <DropdownMenuItem className="more-medium" onSelect={() => window.setTimeout(openFeedback)}>{en ? 'Feedback' : '反馈'}</DropdownMenuItem>
          : <DropdownMenuItem asChild className="more-medium"><Link to="/forum" search={{ view: 'feedback' }}>{en ? 'Feedback' : '反馈'}</Link></DropdownMenuItem>}
        <DropdownMenuSeparator className="more-medium" />
        <DropdownMenuItem asChild><Link to="/catalog">{en ? 'Works archive' : '作品档案库'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link to="/explore">{en ? 'Activity & trending' : '动态与热榜'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link to="/reading-groups">{en ? 'Reading groups' : '阅读小组'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link to="/practice">{en ? 'Practice' : '刷题'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link to="/clients">{en ? 'Download & connect' : '下载与接入'}</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        {!isAuthenticated && <DropdownMenuItem asChild><Link to="/write">{en ? 'Submit a work' : '投稿'}</Link></DropdownMenuItem>}
        {!isAuthenticated && <DropdownMenuItem asChild><Link to="/register" search={{ redirect: href }} preload={false} reloadDocument>{en ? 'Join' : '注册'}</Link></DropdownMenuItem>}
        <DropdownMenuItem asChild><Link to="/guide" search={{ tab: 'start' }}>{en ? 'Help' : '使用帮助'}</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link to="/status">{en ? 'Site status' : '站点状态'}</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
