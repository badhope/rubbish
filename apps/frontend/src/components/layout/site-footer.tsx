import { FormEvent, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, BadgeCheck, Star } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/use-auth'
import { useClaimGithubStar, useGithubStarClaim } from '@/hooks/api/use-growth'
import { GroundPlates } from '@/components/layers/ground-plates'
import { SiteMark } from '@/components/layout/site-mark'
import { Button } from '@/components/ui/button'
import { extractError } from '@/lib/utils'
import { useLang } from '@/lib/i18n'

const REPO_URL = 'https://github.com/badhope/rubbish'

function StarCounter() {
  const lang = useLang()
  const en = lang === 'en'
  const { isAuthenticated } = useAuth()
  const claim = useGithubStarClaim({ enabled: isAuthenticated })
  const submit = useClaimGithubStar()
  const [username, setUsername] = useState('')

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const value = username.trim()
    if (!value) return
    try {
      const result = await submit.mutateAsync(value)
      toast.success(
        result.already_claimed
          ? en
            ? 'This GitHub account is already on record.'
            : '这个 GitHub 账号已经登记过了。'
          : en
            ? `Star verified. +${result.reward_xp} XP added.`
            : `已核验 Star，+${result.reward_xp} 经验到账。`,
      )
      setUsername('')
    } catch (err) {
      toast.error(
        extractError(
          err,
          en ? 'Could not verify the star.' : 'Star 核验没通过',
        ),
      )
    }
  }

  const verified = claim.data?.status === 'verified'
  const repoUrl = claim.data?.repo_url || REPO_URL

  return (
    <div className="border-b pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-lg font-semibold leading-snug">
            <Star className="h-4 w-4 shrink-0 text-[var(--pad)]" />
            {en
              ? 'If this place still deserves another issue, give it a star.'
              : '如果这里还值得再办一版，去给仓库点个 Star。'}
          </p>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
            {en
              ? 'A star helps another reader find it. The server checks GitHub, then adds 25 XP once per account.'
              : '一个 Star 能让下一个读者更容易找到这里。服务端会去 GitHub 核验，确认后一次性加 25 经验。'}
          </p>
        </div>
        <Button asChild size="sm" variant="outline" className="shrink-0">
          <a href={repoUrl} target="_blank" rel="noreferrer">
            {en ? 'Open repo' : '去 GitHub'}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </Button>
      </div>

      {verified ? (
        <p className="mt-3 inline-flex items-center gap-1.5 border border-primary/20 bg-background px-2.5 py-1 text-xs text-primary">
          <BadgeCheck className="h-3.5 w-3.5" />
          {en
            ? `Verified · @${claim.data?.github_username} · +${claim.data?.reward_xp ?? 25} XP`
            : `已核验 · @${claim.data?.github_username} · +${claim.data?.reward_xp ?? 25} 经验`}
        </p>
      ) : isAuthenticated ? (
        <form
          onSubmit={(event) => void onSubmit(event)}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder={en ? 'Your GitHub username' : '你的 GitHub 用户名'}
            aria-label={en ? 'GitHub username' : 'GitHub 用户名'}
            className="h-9 min-w-0 flex-1 border bg-background px-3 font-mono text-xs outline-none focus:border-primary"
            maxLength={39}
          />
          <Button
            type="submit"
            size="sm"
            disabled={submit.isPending || !username.trim()}
          >
            {submit.isPending
              ? en
                ? 'Checking…'
                : '核验中…'
              : en
                ? 'Verify and add XP'
                : '核验并加经验'}
          </Button>
        </form>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          <Link
            to="/login"
            search={{ redirect: '/' }}
            reloadDocument
            className="text-primary underline underline-offset-2"
          >
            {en
              ? 'Sign in to register the account that starred the repo'
              : '登录后登记点 Star 的账号'}
          </Link>
          {en ? '.' : '，核验通过才加经验。'}
        </p>
      )}
    </div>
  )
}

export function SiteFooter({ compact = false }: { compact?: boolean }) {
  const lang = useLang()
  const en = lang === 'en'
  // 邀请函要给已注册的人看，游客点进去只会落在登录页——那种"入口点不开"的
  // 体验比没有入口更差，所以匿名时直接不显示。
  const { isAuthenticated } = useAuth()

  return (
    <footer className="site-footer board">
      <GroundPlates />
      <div
        className={
          compact
            ? 'mx-auto w-full max-w-[1280px] px-5 py-6 sm:px-8'
            : 'mx-auto w-full max-w-[1280px] px-5 py-8 sm:px-8'
        }
      >
        <StarCounter />
        <div
          className={
            compact
              ? 'mt-6 grid gap-6 text-sm md:grid-cols-2'
              : 'mt-8 grid gap-8 text-sm md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]'
          }
        >
          <div>
            <div className="flex items-center gap-2.5">
              <SiteMark className="h-6 w-6" />
              <span className="wordmark">Rubbish</span>
            </div>
            <p className="mt-2 max-w-md text-xs leading-6 text-muted-foreground">
              {en
                ? 'Rubbish is a public desk: readable, writable, arguable. No academic evaluation, no credentials, no proof of study. Site numbers only locate things.'
                : 'Rubbish 是一张公开的桌面：可读，可写，可聊。它不做学术评价，也不出具职称、学分、学历或公开证明；站内编号只用于定位。'}
            </p>
          </div>
          <div>
            <p className="mb-2 text-[10px] text-muted-foreground">
              {en ? 'Around the site' : '走走'}
            </p>
            <ul className="grid grid-cols-2 gap-1.5">
              <li>
                <Link to="/catalog" className="hover:text-primary">
                  {en ? 'Works' : '作品'}
                </Link>
              </li>
              <li>
                <Link to="/issues" className="hover:text-primary">
                  {en ? 'Collections' : '合集'}
                </Link>
              </li>
              <li>
                <Link to="/explore" className="hover:text-primary">
                  {en ? 'Activity' : '动态'}
                </Link>
              </li>
              <li>
                <Link to="/forum" className="hover:text-primary">
                  {en ? 'Forum' : '主题论坛'}
                </Link>
              </li>
              <li>
                <Link to="/small-questions" className="hover:text-primary">
                  {en ? 'Small questions' : '小问题'}
                </Link>
              </li>
              <li>
                <Link to="/search" className="hover:text-primary">
                  {en ? 'Search' : '站内搜索'}
                </Link>
              </li>
              <li>
                <Link to="/tags" className="hover:text-primary">
                  {en ? 'Tags' : '标签与归档'}
                </Link>
              </li>
              <li>
                <Link to="/fields" className="hover:text-primary">
                  {en ? 'Fields' : '方向'}
                </Link>
              </li>
              <li>
                <Link to="/toolbox" className="hover:text-primary">
                  {en ? 'Toolbox' : '工具库'}
                </Link>
              </li>
              <li>
                <Link to="/levels" className="hover:text-primary">
                  {en ? 'Growth' : '成长记录'}
                </Link>
              </li>
              <li>
                <Link
                  to="/issues"
                  search={{ tab: 'reader' }}
                  className="hover:text-primary"
                >
                  {en ? 'Reading lists' : '读者书单'}
                </Link>
              </li>
              <li>
                <Link
                  to="/guide"
                  search={{ tab: 'start' }}
                  className="hover:text-primary"
                >
                  {en ? 'Guide' : '指南'}
                </Link>
              </li>
              <li>
                <Link to="/more" className="hover:text-primary">
                  {en ? 'All features' : '全部功能'}
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="mb-2 text-[10px] text-muted-foreground">
              {en ? 'Rules and contact' : '规则与联系'}
            </p>
            <ul className="space-y-1.5">
              <li>
                <Link
                  to="/guide"
                  search={{ tab: 'policies' }}
                  className="hover:text-primary"
                >
                  {en ? 'Boundaries' : '边界与处理'}
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="hover:text-primary">
                  {en ? 'Privacy' : '隐私政策'}
                </Link>
              </li>
              <li>
                <Link to="/status" className="hover:text-primary">
                  {en ? 'Status' : '站点状态'}
                </Link>
              </li>
              <li>
                <Link to="/accessibility" className="hover:text-primary">
                  {en ? 'Accessibility' : '可访问性说明'}
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-primary">
                  {en ? 'About' : '关于此处'}
                </Link>
              </li>
              {isAuthenticated && (
                <li>
                  <Link to="/invite" className="hover:text-primary">
                    {en ? 'Invitation' : '邀请函'}
                  </Link>
                </li>
              )}
              <li>
                <a
                  href="mailto:info@rubbishasci.cn"
                  className="break-all hover:text-primary"
                >
                  info@rubbishasci.cn
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
          <span>{`© ${new Date().getFullYear()} Rubbish · ${en ? 'Public writing and discussion' : '公开写作与讨论'}`}</span>
          <span>
            {en
              ? 'Write carefully. Absurdity allowed. Keep it in public.'
              : '认真写。允许荒诞。把话留在公开处。'}
          </span>
        </div>
      </div>
    </footer>
  )
}
