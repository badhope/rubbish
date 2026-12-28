import { Link } from '@tanstack/react-router'
import { readAccessRegion } from '@/lib/access'
import { useLang } from '@/lib/i18n'

const SITE_QQ_GROUP = '1084870548'

/**
 * What a signed-out reader finds below the opening while the access wall is on. It names no work, topic or
 * story. The words, links and group are the ones the Rubbish cover had.
 */
export function GuestGate() {
  const overseas = readAccessRegion() === 'overseas'
  const en = useLang() === 'en'
  return (
    <section className="guest-gate" aria-label={en ? 'Access' : '访问方式'} data-i18n-skip>
      <div>
        <h2>{overseas
          ? en ? 'Open to readers outside mainland China' : '文章与主题论坛对境外读者开放'
          : en ? 'Members only' : '仅对注册用户开放'}</h2>
        <p>{overseas
          ? en ? 'Read articles and the Forum without an account. Writing, replying, and account features require an invite.' : '无需注册即可阅读文章和主题论坛；写作、回复与账号功能需要邀请注册。'
          : en ? 'Sign in to read, write, and take part in discussions.' : '登录后可以阅读、写作，并参与站内讨论。'}</p>
        <p className="gate-actions">
          {overseas && <Link to="/rubbish" className="gate-solid">{en ? 'Read an article' : '读文章'}</Link>}
          {overseas && <Link to="/open">{en ? 'Browse the discussions' : '逛讨论'}</Link>}
          {/* An open cover can outlive a deployment. Load the current document for account entry. */}
          <Link to="/login" search={{ redirect: '/' }} preload={false} reloadDocument className={overseas ? undefined : 'gate-solid'}>{en ? 'Sign in' : '登录'}</Link>
          <Link to="/register" preload={false} reloadDocument>{en ? 'Join' : '注册'}</Link>
        </p>
      </div>
      <div className="gate-help">
        <p>{en ? 'No account, or cannot get in? Join the reader group for access.' : '没有账号，或访问不了？加入读者群完成认证。'}</p>
        <p><b>{en ? 'QQ group' : 'QQ 群'} {SITE_QQ_GROUP}</b></p>
        <p>
          <Link to="/forgot-password" preload={false} reloadDocument>{en ? 'Forgot password' : '忘记密码'}</Link>
          <Link to="/restore-account" preload={false} reloadDocument>{en ? 'Restore account' : '恢复账号'}</Link>
        </p>
      </div>
    </section>
  )
}
