import { Link } from '@tanstack/react-router'
import { ArrowUpRight } from 'lucide-react'
import { SiteMark } from '@/components/layout/site-mark'
import { useLang } from '@/lib/i18n'

const REPO_URL = 'https://github.com/badhope/rubbish'

export function SiteFooter({ compact = false }: { compact?: boolean }) {
  const lang = useLang()
  const en = lang === 'en'

  return (
    <footer className={`site-footer board ed-footer${compact ? ' is-compact' : ''}`}>
      <div className="ed-footer-inner">
        <div className="ed-footer-grid">
          <div className="ed-footer-brand">
            <Link to="/" className="ed-footer-logo" aria-label={en ? 'Rubbish home' : 'Rubbish 首页'}>
              <span className="ed-logo-tile" aria-hidden="true">
                <SiteMark />
              </span>
              <span className="ed-footer-wordmark">Rubbish</span>
            </Link>
            <p className="ed-footer-about">
              {en
                ? 'A high-quality community with an academic and knowledge-oriented atmosphere: questions, answers, discussion and following first, with works as what settles out.'
                : '以学术与知识氛围为主的现代内容社区。认真提问，认真回答，认真写一篇。'}
            </p>
            <p className="ed-footer-small">
              {en ? 'Academic & knowledge commons · Not a credentialing body' : '学术与知识社区 · 非学术评价机构'}
            </p>
          </div>

          <nav className="ed-footer-col" aria-label={en ? 'Explore' : '内容'}>
            <p className="ed-footer-kicker">Explore · {en ? 'Content' : '内容'}</p>
            <ul>
              <li>
                <Link to="/catalog">{en ? 'Archive' : '作品档案库'}</Link>
              </li>
              <li>
                <Link to="/forum">{en ? 'Community' : '社区讨论'}</Link>
              </li>
              <li>
                <Link to="/toolbox/academic">{en ? 'Academic assistant' : '学术助手'}</Link>
              </li>
              <li>
                <Link to="/toolbox">{en ? 'Toolbox' : '工具库'}</Link>
              </li>
            </ul>
          </nav>

          <nav className="ed-footer-col" aria-label={en ? 'Archives' : '机构'}>
            <p className="ed-footer-kicker">Archives · {en ? 'Departments' : '机构'}</p>
            <ul>
              <li>
                <Link to="/departments">{en ? 'Six archives' : '六部档案馆'}</Link>
              </li>
              <li>
                <Link to="/departments/$slug" params={{ slug: 'frontier' }}>
                  {en ? 'Frontier Intelligence' : '前沿情报部'}
                </Link>
              </li>
              <li>
                <Link to="/departments/$slug" params={{ slug: 'strategy' }}>
                  {en ? 'Strategic Analysis' : '战略研判部'}
                </Link>
              </li>
              <li>
                <Link to="/departments/$slug" params={{ slug: 'field' }}>
                  {en ? 'Field Operations' : '外勤管理部'}
                </Link>
              </li>
              <li>
                <Link to="/departments/$slug" params={{ slug: 'paranormal' }}>
                  {en ? 'Paranormal Studies' : '超自然分部'}
                </Link>
              </li>
              <li>
                <Link to="/departments/$slug" params={{ slug: 'special' }}>
                  {en ? 'Case Files' : '特别调查部'}
                </Link>
              </li>
              <li>
                <Link to="/departments/$slug" params={{ slug: 'machines' }}>
                  {en ? 'Intelligence Machines' : '机器智能部'}
                </Link>
              </li>
            </ul>
          </nav>

          <nav className="ed-footer-col" aria-label={en ? 'About' : '关于'}>
            <p className="ed-footer-kicker">About · {en ? 'About' : '关于'}</p>
            <ul>
              <li>
                <Link to="/about">{en ? 'About Rubbish' : '关于 Rubbish'}</Link>
              </li>
              <li>
                <Link to="/guide" search={{ tab: 'policies' }}>{en ? 'Platform guide' : '平台指南'}</Link>
              </li>
              <li>
                <Link to="/privacy">{en ? 'Privacy' : '隐私政策'}</Link>
              </li>
              <li>
                <Link to="/accessibility">{en ? 'Accessibility' : '可访问性'}</Link>
              </li>
              <li>
                <Link to="/status">{en ? 'Site status' : '站点状态'}</Link>
              </li>
              <li>
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  GitHub
                  <ArrowUpRight className="inline h-3 w-3" aria-hidden="true" />
                </a>
              </li>
            </ul>
          </nav>
        </div>

        <div className="ed-footer-meta">
          <span>{`© ${new Date().getFullYear()} Rubbish`}</span>
          <span>
            {en
              ? 'Write carefully. Absurdity allowed. Keep it in public.'
              : '认真写。允许荒诞。把话留在公开处。'}
          </span>
        </div>

        <div className="ed-footer-mark" aria-hidden="true">
          <span className="ed-footer-big">Rubbish</span>
          <span className="ed-logo-tile ed-logo-tile--big">
            <SiteMark />
          </span>
        </div>
      </div>
    </footer>
  )
}