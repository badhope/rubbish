import { Link } from '@tanstack/react-router'
import { LanguageButton } from '@/components/language-button'
import { readAccessRegion } from '@/lib/access'
import { CLOSED, project, VIEW } from '@/lib/layers'
import { Board } from '@/components/layers/layer-stack'
import { useLang } from '@/lib/i18n'

const SITE_QQ_GROUP = '1084870548'

const COVER = { ...VIEW, gap: 40 }
const BLANK = [{ ...CLOSED[0], depth: 190 }, { ...CLOSED[0], depth: 190 }, { ...CLOSED[0], depth: 190 }]

/** What a signed-out reader sees while the access wall is on. No work appears here: three blank boards, and the site's letter printed on the top one. */
export function GuestCover() {
  const overseas = readAccessRegion() === 'overseas'
  const en = useLang() === 'en'
  return (
    <div className="guest-cover board" data-i18n-skip>
      <header>
        <Link to="/" aria-label={en ? 'Rubbish home' : 'Rubbish 首页'} className="wordmark">Rubbish</Link>
        <LanguageButton />
      </header>
      <main>
        <div className="guest-cover-head">
          <h1 className={en ? 'home-en' : undefined}>
            {overseas
              ? en ? 'Open to readers outside mainland China' : <><span>文章与主题论坛</span><span>对境外读者开放</span></>
              : en ? 'Members only' : <><span>仅对</span><span>注册用户</span><span>开放</span></>}
          </h1>
          <svg viewBox="-106 -2 278 222" aria-hidden="true" focusable="false">
            {BLANK.map((layer, index) => <Board key={index} layer={layer} index={index} view={COVER} detail={false} />).reverse()}
            <g transform={project(BLANK[0], 0, COVER).matrix}><g transform="translate(38 22) scale(3.1) translate(-16 -8)">
              <path className="guest-letter" d="M17 13h18.5c8.8 0 14.3 4.6 14.3 12 0 5.6-3.2 9.6-8.6 11l11.4 15H40.4L30.5 37.2h-4.2v13.8H17V13Zm9.3 7.7v9.1h8.5c4 0 6.4-1.7 6.4-4.6 0-2.8-2.4-4.5-6.4-4.5h-8.5Z" />
              <path className="guest-arrow" d="M45.5 8.5c4.2 1.4 7.2 4.6 8.4 8.6.5 1.7.9 4.4 1.1 6.9l-6.2-1.2" />
            </g></g>
          </svg>
        </div>
        <div className="guest-cover-foot">
          <div>
            <p>{overseas
              ? en ? 'Read articles and the Forum without an account. Writing, replying, and account features require an invite.' : '无需注册即可阅读文章和主题论坛；写作、回复与账号功能需要邀请注册。'
              : en ? 'Sign in to read, write, and take part in discussions.' : '登录后可以阅读、写作，并参与站内讨论。'}</p>
            {overseas && <div className="guest-actions">
              <Link to="/catalog" className="guest-solid">{en ? 'Read an article' : '读文章'}</Link>
              <Link to="/forum">{en ? 'Browse the Forum' : '逛主题论坛'}</Link>
            </div>}
            {/* An open cover can outlive a deployment. Load the current document for account entry. */}
            <div className="guest-actions">
              <Link to="/login" search={{ redirect: '/' }} preload={false} reloadDocument className={overseas ? undefined : 'guest-solid'}>{en ? 'Sign in' : '登录'}</Link>
              <Link to="/register" preload={false} reloadDocument>{en ? 'Join' : '注册'}</Link>
            </div>
          </div>
          <div className="guest-help">
            <p>{en ? 'No account, or cannot get in? Join the reader group for access.' : '没有账号，或访问不了？加入读者群完成认证。'}</p>
            <p className="guest-group">{en ? 'QQ group' : 'QQ 群'} <span className="fig-n">{SITE_QQ_GROUP}</span></p>
            <p className="guest-links">
              <Link to="/forgot-password" preload={false} reloadDocument>{en ? 'Forgot password' : '忘记密码'}</Link>
              <Link to="/restore-account" preload={false} reloadDocument>{en ? 'Restore account' : '恢复账号'}</Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}
