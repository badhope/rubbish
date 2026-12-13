import { MedalShowcase } from '@/components/growth/showcase'
import { GrowthLog, GrowthNotice } from '@/components/growth/feedback'
import { useEffect } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, Award, Gauge, LockKeyhole, Sparkles } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { useGamificationProfile } from '@/hooks/api/use-modules'
import { useMe } from '@/hooks/api/use-auth'
import { useShopItems } from '@/hooks/api/use-shop'
import { BadgeWall } from '@/components/growth/badge-wall'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { PageHeader } from '@/components/common/page-header'
import { RoleApplicationPanel } from '@/components/levels/role-application-panel'
import { ACTIVITY_BANDS, levelForXp, nextBand } from '@/lib/activity-levels'
import { LEVEL_COPY, LEVEL_FRAMES, titleLine, titleText } from '@/lib/growth'
import { useLang } from '@/lib/i18n'

export const Route = createFileRoute('/levels')({
  component: LevelsPage,
})

const IDENTITY_ROWS = [
  {
    label: { zh: '站点管理组', en: 'Site group' },
    who: { zh: '总协调 / 站务组', en: 'Coordination / site operations' },
    body: {
      zh: '管站点设置、审计、权限分配与侵权申诉，也参与内容整理。',
      en: 'Handles site settings, audit, access assignment, and infringement appeals; also takes part in editing.',
    },
  },
  {
    label: { zh: '内容工作组', en: 'Content group' },
    who: { zh: '内容整理 / 互评成员 / 资深互评成员', en: 'Editors / peer reviewers / senior peer reviewers' },
    body: {
      zh: '做基础整理、互评和内容核对；不碰站点设置、审计与权限分配。',
      en: 'Does basic editing, peer review, and content checks; does not touch site settings, audit, or access assignment.',
    },
  },
  {
    label: { zh: '成员组', en: 'Member group' },
    who: { zh: '作者 / 成员', en: 'Authors / members' },
    body: {
      zh: '能读、能说话、能回应、能写一篇；所有公开内容都开放阅读。',
      en: 'Can read, speak, reply, and write a piece; all public content is open to read.',
    },
  },
]

const XP_SOURCES = [
  { zh: '注册、确认规范、首次阅读作品', en: 'Registration, confirming guidelines, first visits to works' },
  { zh: '说话、回应、每日签到', en: 'Speaking, replying, daily check-in' },
  { zh: '发布作品、作品公开、参与互评', en: 'Publishing a piece, making it public, taking part in peer review' },
  { zh: '内容整理与社区治理', en: 'Editing and community stewardship' },
]
function LevelsPage() {
  const lang = useLang()
  const en = lang === 'en'
  const { isAuthenticated } = useAuth()
  const me = useMe(isAuthenticated)
  const profile = useGamificationProfile({ enabled: isAuthenticated, full: true })
  const shop = useShopItems()
  const xp = profile.data?.level?.activity?.xp ?? profile.data?.xp ?? me.data?.xp ?? 0
  const currentLevel = profile.data?.level?.activity?.level ?? levelForXp(xp)
  const currentBand = ACTIVITY_BANDS.find((band) => band.level === currentLevel) ?? ACTIVITY_BANDS[0]
  const next = nextBand(currentLevel)
  const toNext = profile.data?.level?.activity?.to_next ?? (next ? Math.max(0, next.floor - xp) : 0)
  const progress = profile.data?.level?.activity?.progress ?? (next
    ? Math.max(0, Math.min(1, (xp - currentBand.floor) / Math.max(1, next.floor - currentBand.floor)))
    : 1)
  const titleKey = profile.data?.title_key ?? LEVEL_COPY.find((row) => row.level === currentLevel)?.key ?? 'newcomer'
  const customTitle = profile.data?.custom_title?.trim()
  const displayTitle = customTitle || titleText(titleKey, lang)
  const badgeCount = profile.data?.unlocked_count ?? 0
  const totalBadges = profile.data?.total_badges ?? 0

  useEffect(() => {
    document.title = en
      ? 'Growth record · Titles, medals and XP — Rubbish'
      : '成长记录 · 称号、勋章与经验'
  }, [en])

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader
        title={en ? 'Growth record' : '成长记录'}
        description={
          en
            ? 'See your progress and choose which medals to share. Levels do not affect account permissions.'
            : '查看经验和等级，挑选想展示的勋章。等级不影响账号权限。'
        }
      />

      {isAuthenticated ? (
        <Card className="overflow-hidden border-primary/20 bg-primary/[0.03]">
          <CardContent className="grid gap-4 p-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-6 sm:p-7">
            <div className="relative hidden h-28 w-28 sm:flex shrink-0 flex-col items-center justify-center rounded-full border border-primary/25 bg-background text-center shadow-inner">
              <span className="text-[9px] text-muted-foreground">
                {en ? 'Level' : '等级'}
              </span>
              <span className="font-mono text-3xl font-semibold leading-none text-primary">
                {String(currentLevel).padStart(2, '0')}
              </span>
              <span className="absolute -bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap border bg-background px-2 py-0.5 text-[11px] text-primary">
                {displayTitle}
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-[13px] text-muted-foreground">
                    <span className="sm:hidden">Lv.{currentLevel} · </span>
                    {customTitle ? en ? 'Custom title' : '自选称号' : en ? 'Your title' : '等级称号'}
                  </p>
                  <h2 className="mt-1 text-2xl tracking-tight">{displayTitle}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{titleLine(titleKey, lang)}</p>
                </div>
                <div className="text-sm text-muted-foreground sm:text-right">
                  <p>
                    <span className="font-mono text-lg text-foreground">{xp}</span> {en ? 'XP' : '累计经验'}
                  </p>
                  <p className="mt-1 text-xs">
                    {next ? (en ? `${toNext} to next` : `距离「${titleText(LEVEL_COPY.find(row => row.level === currentLevel + 1)?.key, lang)}」还差 ${toNext} 经验`) : en ? 'Top band' : '已达最高等级'}
                  </p>
                </div>
              </div>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 border bg-background px-2 py-1 text-xs">
                  <Award className="h-3.5 w-3.5 text-primary" />
                  {en ? `${badgeCount} / ${totalBadges} medals` : `${badgeCount} / ${totalBadges} 枚勋章`}
                </span>
                <Button asChild variant="outline" size="sm">
                  <Link to="/me" search={{ tab: 'points' }}>
                    {en ? 'Redeem and dress' : '去兑换与装扮'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-dashed">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-muted-foreground sm:p-5">
            <span>
              {en
                ? 'Sign in to see your own XP, title, and medal wall.'
                : '登录后能看见自己的经验、称号和整面勋章墙。游客也可以先看下面的轨道。'}
            </span>
            <Button asChild size="sm">
              <Link to="/login" search={{ redirect: '/levels' }}>
                {en ? 'Sign in' : '登录查看'}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {isAuthenticated && profile.data && <>
        <GrowthNotice key={profile.data.user_id} profile={profile.data} />
        {profile.data.showcase && <MedalShowcase key={'showcase-' + profile.data.user_id} settings={profile.data.showcase} badges={profile.data.badges} />}
        <GrowthLog profile={profile.data} />
      </>}
      {isAuthenticated ? <RoleApplicationPanel /> : null}

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] text-muted-foreground">{en ? 'THE LADDER' : '称号轨道'}</p>
            <h2 className="mt-1 text-2xl tracking-tight">{en ? 'Ten bands, one table' : '十档，一张桌子'}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              {en
                ? 'Same thresholds for everyone. No purchase, no shortcut, no inherited rank.'
                : '同一条起跑线，同一个门槛。不能买，不能继承，也没有谁能替你走。'}
            </p>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            {en ? `current ${currentLevel}/10` : `当前 ${currentLevel}/10`}
          </span>
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {LEVEL_COPY.map((row) => {
            const band = ACTIVITY_BANDS.find((item) => item.level === row.level)!
            const active = row.level === currentLevel
            const passed = row.level < currentLevel
            return (
              <div
                key={row.level}
                className={[
                  'relative border px-3 py-3',
                  active
                    ? 'border-primary bg-primary/[0.06]'
                    : passed
                      ? 'border-primary/15 bg-background'
                      : 'bg-muted/10',
                ].join(' ')}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-mono text-lg font-semibold leading-none">{String(row.level).padStart(2, '0')}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">{band.floor}+</p>
                </div>
                <p className="mt-2 text-sm">{titleText(row.key, lang)}</p>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{en ? row.shortEn : row.short}</p>
                {active ? (
                  <Badge variant="outline" className="mt-2 border-primary/30 text-[9px] text-primary">
                    {en ? 'You are here' : '你在这里'}
                  </Badge>
                ) : null}
              </div>
            )
          })}
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] text-muted-foreground">{en ? 'LEVEL PERKS' : '等级权益'}</p>
            <h2 className="mt-1 text-2xl tracking-tight">{en ? 'Only edges you can see' : '只换看得见的边线'}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              {en
                ? 'Reaching a band unlocks a profile frame you can switch to in “Look”. It does not unlock reading, writing, review, or moderation rights. The ladder stays a record of participation, not a second permission system.'
                : '到档位就自动解锁一款头像框，可在「身份装扮」里直接切换。它不解锁阅读、投稿、互评或管理权限——等级仍然只记录参与，不是第二套权限。'}
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/me" search={{ tab: 'points' }}>
              {en ? 'Open look settings' : '去身份装扮'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-3">
          {LEVEL_FRAMES.map((frame) => {
            const band = ACTIVITY_BANDS.find((item) => item.level === frame.level)!
            const unlocked = currentLevel >= frame.level
            const gap = Math.max(0, band.floor - xp)
            return (
              <div
                key={frame.key}
                className={`border px-4 py-4 ${unlocked ? 'border-primary/30 bg-primary/[0.04]' : 'bg-muted/10'}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-mono text-lg font-semibold leading-none">Lv.{String(frame.level).padStart(2, '0')}</p>
                  <span className={`text-[10px] ${unlocked ? 'text-primary' : 'text-muted-foreground'}`}>
                    {unlocked ? (en ? 'Unlocked' : '已解锁') : (en ? `${gap} XP to go` : `还差 ${gap} 经验`)}
                  </span>
                </div>
                <div className="mt-3 flex items-start gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-[10px] text-primary avatar-frame-${frame.key}`}
                  >
                    {String(frame.level).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{en ? frame.en : frame.zh}</p>
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{en ? frame.lineEn : frame.line}</p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[13px] text-muted-foreground">{en ? 'THE WALL' : '勋章墙'}</p>
            <h2 className="mt-1 text-2xl tracking-tight">{en ? 'Marks left by what you did' : '做过的事，留下的印'}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              {en
                ? 'Locked medals show what is still missing, not a ranking. Secret ones appear only after they are earned.'
                : '锁着的勋章会写出还差什么，不写成排行榜。隐藏勋章只在拿到后出现。'}
            </p>
          </div>
          {profile.data ? (
            <span className="font-mono text-[11px] text-muted-foreground">
              {en ? `${profile.data.unlocked_count} unlocked` : `已解锁 ${profile.data.unlocked_count} 枚`}
            </span>
          ) : null}
        </div>
        {!isAuthenticated ? (
          <div className="mt-4 border border-dashed p-5 text-sm text-muted-foreground">
            {en
              ? 'Sign in to manage your medals and their visibility.'
              : '登录后查看自己的勋章、设置展示范围和佩戴主勋章。'}
          </div>
        ) : profile.isLoading ? (
          <p className="mt-4 border-y py-6 text-sm text-muted-foreground">{en ? 'Loading medals…' : '正在取勋章…'}</p>
        ) : profile.data ? (
          <div className="mt-5">
            <BadgeWall badges={profile.data.badges} lang={lang} />
          </div>
        ) : (
          <p className="mt-4 border-y py-6 text-sm text-muted-foreground">
            {en ? 'The medal wall did not load. Refresh and try again.' : '勋章墙没取到，刷新一次再试。'}
          </p>
        )}
      </section>

      <section className="grid gap-4 border-y py-6 sm:grid-cols-2">
        <div className="border-l-2 border-primary pl-4">
          <p className="flex items-center gap-2 font-medium">
            <Gauge className="h-4 w-4 text-primary" />
            {en ? 'Identity decides what you can do' : '身份决定“能做什么”'}
          </p>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {en
              ? 'Roles inherit downward: the site group carries the content group, which carries members. Rank is not a trophy.'
              : '角色一层层往下继承：站点管理组有内容工作组的全部能力，内容工作组有成员组的能力。它不是奖杯。'}
          </p>
        </div>
        <div className="border-l-2 border-border pl-4">
          <p className="flex items-center gap-2 font-medium">
            <LockKeyhole className="h-4 w-4 text-primary" />
            {en ? 'XP does not buy permissions' : '经验不换权限'}
          </p>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {en
              ? 'Ten bands, same start. A high band does not unlock review or management; a low one does not block reading or speaking.'
              : '档位 1 到 10 由经验推进，所有人同一条起跑线。经验高，不会自动拿到互评或管理权限；低，也不会被挡在阅读和说话之外。'}
          </p>
        </div>
      </section>

      <section>
        <h2 className="flex items-center gap-2 text-2xl tracking-tight">
          <Sparkles className="h-4 w-4 text-primary" />
          {en ? 'Where XP comes from' : '经验从哪里来'}
        </h2>
        <div className="mt-3 grid gap-2 border-y py-4 sm:grid-cols-2">
          {XP_SOURCES.map((source) => (
            <p key={source.zh} className="flex items-start gap-2 text-sm text-muted-foreground">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
              {en ? source.en : source.zh}
            </p>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-2xl tracking-tight">{en ? 'Identity and permissions' : '身份与权限'}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {en ? 'Each layer carries the one below. Bands are not in this table.' : '上一层有下一层的全部权限；档位不在这张表里。'}
        </p>
        <div className="mt-4 space-y-2">
          {IDENTITY_ROWS.map((row, index) => (
            <div
              key={row.label.zh}
              className="grid gap-2 border bg-card p-4 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-start"
              style={{ marginLeft: `${index * 12}px` }}
            >
              <p className="font-medium">{en ? row.label.en : row.label.zh}</p>
              <div>
                <p className="text-xs text-muted-foreground">{en ? row.who.en : row.who.zh}</p>
                <p className="mt-1 text-sm leading-6">{en ? row.body.en : row.body.zh}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {(shop.data?.length ?? 0) > 0 ? (
        <section className="border-t pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[13px] text-muted-foreground">{en ? 'COUNTER' : '兑换台'}</p>
              <p className="mt-1 text-xl">{en ? 'Small things, bought with participation' : '用参与换一点小东西'}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {en
                  ? 'Only in-site cosmetics and editorial favours. No cash, no transfer, no permissions.'
                  : '只换站内装扮和编辑小忙，不涉及现金、转让和权限。'}
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/me" search={{ tab: 'points' }}>
                {en ? 'Open the counter' : '去兑换'}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  )
}
