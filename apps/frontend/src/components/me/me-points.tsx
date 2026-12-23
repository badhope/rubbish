import { useInlineReward } from '@/components/growth/feedback'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, CheckCheck, ChevronDown, Coins, Gift, ShoppingBag } from 'lucide-react'
import { toast } from 'sonner'
import { useCheckin, useWallet } from '@/hooks/api/use-currency'
import { useMyPurchases, usePurchaseItem, useShopItems } from '@/hooks/api/use-shop'
import { useGamificationProfile } from '@/hooks/api/use-modules'
import { useSetProfileLook } from '@/hooks/api/use-growth'
import { BadgeWall } from '@/components/growth/badge-wall'
import { GrowthRecord } from '@/components/growth/growth-record'
import { frameText, LEVEL_FRAMES, levelFrameKeys, titleText } from '@/lib/growth'
import { Button } from '@/components/ui/button'
import { extractError } from '@/lib/utils'
import { useLang } from '@/lib/i18n'
import { formatCoins, shortDateTime } from './format'

function SectionTitle({
  title,
  hint,
  action,
}: {
  title: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="mt-1 text-xl tracking-tight">{title}</h2>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      {action}
    </div>
  )
}

export function MePoints({ section }: { section?: string }) {
  const lang = useLang()
  const en = lang === 'en'
  const wallet = useWallet()
  const checkin = useCheckin()
  const reward = useInlineReward()
  const items = useShopItems()
  const purchases = useMyPurchases()
  const growth = useGamificationProfile()
  const setLook = useSetProfileLook()
  const buy = usePurchaseItem()
  const [showLedger, setShowLedger] = useState(false)
  const [buyingId, setBuyingId] = useState<number | null>(null)
  const currentFrame = growth.data?.profile_frame ?? ''
  const currentTitle = growth.data?.custom_title ?? ''
  const ownedFrames = growth.data?.owned_frames ?? []
  const ownedTitles = growth.data?.owned_titles ?? []
  const activityLevel = growth.data?.level?.activity?.level ?? 1
  const levelFrames =
    growth.data?.level?.activity?.level_frames ?? levelFrameKeys(activityLevel)
  const availableFrames = [
    ...ownedFrames,
    ...levelFrames.filter((item) => !ownedFrames.includes(item)),
  ]
  const onLook = async (nextFrame: string, nextTitle: string) => {
    try {
      await setLook.mutateAsync({ profile_frame: nextFrame || null, custom_title: nextTitle || null })
      toast.success('装扮已换好')
    } catch (err) {
      toast.error(extractError(err, '换装扮失败'))
    }
  }

  const onCheckin = async (anchor: HTMLButtonElement) => {
    try {
      const result = await checkin.mutateAsync()
      if (result.xp_awarded === 0) toast.info('今天已经签到过了')
      else reward.show('checkin', result.xp_awarded, '签到成功', anchor)
    } catch (err) {
      toast.error(extractError(err, '签到失败'))
    }
  }

  const activeSection = section === 'growth' ? 'growth' : 'wallet'

  const onBuy = async (id: number, name: string) => {
    setBuyingId(id)
    try {
      const result = await buy.mutateAsync(id)
      toast.success(`已兑换「${name}」${result.note ? `：${result.note}` : ''}`)
    } catch (err) {
      toast.error(extractError(err, '兑换失败'))
    } finally {
      setBuyingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <nav className="review-switch me-library-switch" aria-label="经验与成长分区">
        <Link to="/me" search={{ tab: 'points' }} data-active={activeSection === 'wallet' ? '' : undefined} aria-current={activeSection === 'wallet' ? 'page' : undefined}>
          经验与兑换
        </Link>
        <Link to="/me" search={{ tab: 'points', section: 'growth' }} data-active={activeSection === 'growth' ? '' : undefined} aria-current={activeSection === 'growth' ? 'page' : undefined}>
          成长记录
        </Link>
      </nav>

      {activeSection === 'growth' ? (
        <GrowthRecord />
      ) : (
      <div className="space-y-9">
      <section>
        <SectionTitle
          title="可用经验"
          hint="可用经验可以兑换站内装扮，不能充值或转让。兑换不会减少累计经验，也不会影响等级。"
        />
        <div className="grid gap-4 border-y py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <p className="text-4xl leading-none tracking-tight text-primary">
              {formatCoins(wallet.data?.balance)}
              <span className="ml-2 font-sans text-sm font-normal text-muted-foreground">可用经验</span>
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {en
                ? `${formatCoins(wallet.data?.total_earned)} XP earned in total`
                : `累计获得 ${formatCoins(wallet.data?.total_earned)} 可用经验`}
            </p>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              <span>今日收入上限 {wallet.data?.daily_earn_cap ?? 5} 经验</span>
              <span>本月全站已发 {wallet.data?.monthly_issued ?? 0} / {wallet.data?.monthly_issue_cap ?? 5000} 经验</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {reward.line}
            {wallet.data?.checked_in_today ? (
              <span className="inline-flex h-9 items-center gap-1.5 border bg-muted/30 px-3 text-sm text-muted-foreground">
                <CheckCheck className="h-3.5 w-3.5" />
                今日已签到
              </span>
            ) : (
              <Button size="sm" onClick={event => void onCheckin(event.currentTarget)} disabled={checkin.isPending}>
                <Coins className="h-3.5 w-3.5" />
                {checkin.isPending ? '签到中…' : '签到领经验'}
              </Button>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link to="/guide" search={{ tab: 'help' }}>
                经验说明
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {growth.data ? (
        <section id="identity-look">
          <SectionTitle
            title="身份装扮"
            hint="称号和头像框只改展示，不进权限判断。兑换过的款式可以随时换回来，不用再花经验。"
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/me" search={{ tab: 'points', section: 'growth' }}>
                  看完整勋章墙
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            }
          />
          <div className="grid gap-4 border-y py-5 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">当前称号</p>
              <p className="mt-1 text-xl" data-i18n-skip>{currentTitle || titleText(growth.data.title_key, lang)}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {currentTitle ? '来自兑换或授予的自定义称号' : '按累计经验自动给的称号'}
              </p>
              {ownedTitles.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void onLook(currentFrame, '')
                    }}
                    className={`border px-2 py-1 text-[11px] ${!currentTitle ? 'border-primary bg-primary/5 text-primary' : 'text-muted-foreground hover:border-primary/40'}`}
                  >
                    等级称号
                  </button>
                  {ownedTitles.map((item) => (
                    <button
                      data-i18n-skip
                      key={item}
                      type="button"
                      onClick={() => {
                        void onLook(currentFrame, item)
                      }}
                      className={`border px-2 py-1 text-[11px] ${currentTitle === item ? 'border-primary bg-primary/5 text-primary' : 'text-muted-foreground hover:border-primary/40'}`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">还没有自定义称号；下面兑换台有「夜航员」和「拾荒者」。</p>
              )}
            </div>
            <div>
              <p className="text-xs text-muted-foreground">当前头像框</p>
              <p className="mt-1 text-xl">{frameText(currentFrame, lang)}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                只在身份卡和公开主页生效，不改变头像本身。等级到 5 / 8 / 10 会自动解锁三款，兑换台的款式兑完也能反复切换。
              </p>
              {availableFrames.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void onLook('', currentTitle)
                    }}
                    className={`border px-2 py-1 text-[11px] ${!currentFrame ? 'border-primary bg-primary/5 text-primary' : 'text-muted-foreground hover:border-primary/40'}`}
                  >
                    默认
                  </button>
                  {availableFrames.map((item) => {
                    const perk = LEVEL_FRAMES.find((frame) => frame.key === item)
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => {
                          void onLook(item, currentTitle)
                        }}
                        className={`border px-2 py-1 text-[11px] ${currentFrame === item ? 'border-primary bg-primary/5 text-primary' : 'text-muted-foreground hover:border-primary/40'}`}
                      >
                        {frameText(item, lang)}
                        {perk ? <span className="ml-1 font-mono text-[9px] text-primary">Lv.{perk.level}</span> : null}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  还没有头像框；升到 5 级会解锁「铜线」，兑换台也有「手稿边」和「朱印」。
                </p>
              )}
            </div>
          </div>
          <div className="mt-4 border bg-muted/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {en
                  ? `${growth.data.unlocked_count} of ${growth.data.total_badges} badges earned`
                  : `${growth.data.unlocked_count} / ${growth.data.total_badges} 枚勋章`}
              </p>
              <Link to="/me" search={{ tab: 'points', section: 'growth' }} className="text-xs text-primary hover:underline">
                看整面墙
              </Link>
            </div>
            <div className="mt-3">
              <BadgeWall badges={growth.data.badges} compact lang={lang} />
            </div>
          </div>
        </section>
      ) : null}

      <section>
        <SectionTitle
          title="经验兑换"
          hint="只兑换站内虚拟权益，不涉及现金、充值和实物；自动权益即时生效，人工权益由站务在站内处理。"
          action={
            <span className="font-mono text-xs text-muted-foreground">
              {items.data?.length ?? 0} {en ? (items.data?.length === 1 ? 'item' : 'items') : '件'}
            </span>
          }
        />
        {items.isLoading ? <p className="border-y py-6 text-sm text-muted-foreground">加载中…</p> : null}
        {!items.isLoading && (items.data?.length ?? 0) === 0 ? (
          en ? (
            <p className="border-y py-6 text-sm text-muted-foreground">Nothing is listed in the exchange right now.</p>
          ) : (
            <p className="border-y py-6 text-sm text-muted-foreground">兑换区暂时没有上架权益。</p>
          )
        ) : null}
        {(items.data?.length ?? 0) > 0 ? (
          <div className="divide-y border-y">
            {items.data?.map((item) => {
              const soldOut = item.stock !== null && item.stock <= 0
              const insufficient = (wallet.data?.balance ?? 0) < item.price_coin
              return (
                <div key={item.id} className="grid gap-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                  <div className="flex min-w-0 items-start gap-3">
                    {item.cover_url ? (
                      <img
                        src={item.cover_url}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-8 w-8 shrink-0 border object-cover"
                      />
                    ) : (
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center border bg-muted/25 text-muted-foreground">
                        <Gift className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {item.name}
                        {item.effect === 'accent_unlock' || item.effect.startsWith('frame:') || item.effect.startsWith('title:') ? (
                          <span className="ml-2 text-[10px] font-normal text-primary">自动生效</span>
                        ) : (
                          <span className="ml-2 text-[10px] font-normal text-muted-foreground">人工处理</span>
                        )}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description || '暂无说明'}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                    <div className="text-right">
                      <p className="font-mono text-sm font-semibold text-primary">{formatCoins(item.price_coin)} 经验</p>
                      <p className="text-[10px] text-muted-foreground">
                        {item.stock === null ? '不限量' : soldOut ? '已售罄' : `剩 ${item.stock} 件`}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={soldOut ? 'outline' : 'default'}
                      disabled={soldOut || insufficient || buyingId === item.id}
                      onClick={() => void onBuy(item.id, item.name)}
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      {soldOut ? '已售罄' : insufficient ? '经验不足' : buyingId === item.id ? '兑换中…' : '兑换'}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : null}
        {(purchases.data?.length ?? 0) > 0 ? (
          <div className="border-b py-4">
            <p className="mb-2 text-xs font-medium text-muted-foreground">最近兑换</p>
            <ul className="divide-y">
              {purchases.data?.slice(0, 5).map((purchase) => (
                <li key={purchase.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                  <span>{purchase.item_name}</span>
                  <span className="text-muted-foreground">
                    {purchase.note ||
                      ({ paid: '待站务处理', fulfilled: '已生效', rejected: '已驳回' }[purchase.status] ??
                        purchase.status)}
                  </span>
                  <span className="font-mono text-primary">-{formatCoins(purchase.price_coin)} 经验</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section>
        <SectionTitle
          title="可用经验收支"
          hint="只展示最近记录；完整记录以服务端为准。"
          action={
            <Button variant="ghost" size="sm" onClick={() => setShowLedger((value) => !value)}>
              {showLedger ? '收起' : `展开 ${wallet.data?.recent.length ?? 0} 条`}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showLedger ? 'rotate-180' : ''}`} />
            </Button>
          }
        />
        {!showLedger ? null : (wallet.data?.recent.length ?? 0) === 0 ? (
          <p className="border-y py-5 text-sm text-muted-foreground">{en ? 'No XP history yet.' : '还没有经验记录。'}</p>
        ) : (
          <ul className="divide-y border-y">
            {wallet.data?.recent.map((event, index) => (
              <li key={`${event.reason}-${index}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 truncate">
                  {event.label}
                  {event.note ? <span className="text-muted-foreground"> · {event.note}</span> : null}
                  <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                    {shortDateTime(event.created_at)}
                  </span>
                </span>
                <span className={`shrink-0 font-mono text-xs ${event.delta > 0 ? 'text-primary' : 'text-muted-foreground'}`}>
                  {event.delta > 0 ? '+' : ''}{event.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
      )}
    </div>
  )
}
