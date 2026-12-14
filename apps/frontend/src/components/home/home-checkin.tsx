import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, CheckCheck, Coins } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useInlineReward } from '@/components/growth/feedback'
import { useCheckin, useWallet } from '@/hooks/api/use-currency'
import { formatCoins } from '@/components/me/format'
import { extractError } from '@/lib/utils'
import { useLang } from '@/lib/i18n'
import { dailyDateLabel, quoteForDay } from '@/lib/daily-home'
import { dailyQuotes } from '@/data/daily-quotes'

/** 首页的一块轻签到：只做“今天来过了”和“顺手领一下”，不抢作品与讨论的版面。 */
export function HomeCheckin() {
  const en = useLang() === 'en'
  const wallet = useWallet()
  const checkin = useCheckin()
  const reward = useInlineReward()
  const [postcardOpen, setPostcardOpen] = useState(false)
  const data = wallet.data

  // 钱包失败时不占位、不弹错；首页其余内容照常可用。
  if (wallet.isError || !data) return null

  const amount = data.rules.find(rule => rule.reason === 'checkin.daily')?.amount ?? 1
  const checked = data.checked_in_today
  const streak = data.streak ?? 0
  const today = new Date()
  const quote = quoteForDay(dailyQuotes, today)

  const onCheckin = async (anchor: HTMLButtonElement) => {
    try {
      const result = await checkin.mutateAsync()
      if (result.xp_awarded === 0) toast.info(en ? 'Already checked in today.' : '今天已经签到过了')
      else reward.show('checkin', result.xp_awarded, en ? 'Checked in.' : '签到成功', anchor)
      setPostcardOpen(true)
    } catch (err) {
      toast.error(extractError(err, en ? 'Check-in failed.' : '签到失败'))
    }
  }

  return (
    <section className="home-checkin" aria-labelledby="home-checkin-title">
      {reward.line}
      <div className="home-checkin-copy">
        <h2 id="home-checkin-title" className="home-checkin-kicker">
          {en ? 'Daily check-in' : '每日签到'}
        </h2>
        <p className="home-checkin-title">
          {checked
            ? en ? `Day ${streak} — you were already here.` : `连续第 ${streak} 天，今天已经来过了。`
            : en ? `One click, ${amount} XP.` : `点一下，领 ${amount} 经验。`}
        </p>
        <p className="home-checkin-note">
          {checked
            ? en ? 'Come back tomorrow; a streak earns a bonus.' : '明天再来，连续签到有额外奖励。'
            : en ? 'No long piece needed. XP can be exchanged for site cosmetics.' : '不写长文也能留下一点痕迹，经验可以换站内装扮。'}
        </p>
      </div>
      <div className="home-checkin-actions">
        <p className="home-checkin-balance">
          <strong>{formatCoins(data.balance)}</strong>
          <span>{en ? 'available XP' : '可用经验'}</span>
        </p>
        {checked ? (
          <button type="button" className="home-checkin-done" onClick={() => setPostcardOpen(true)}>
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {en ? 'Checked in · postcard' : '今日已签 · 看明信片'}
          </button>
        ) : (
          <Button
            size="sm"
            onClick={event => void onCheckin(event.currentTarget)}
            disabled={checkin.isPending}
          >
            <Coins className="h-3.5 w-3.5" aria-hidden="true" />
            {checkin.isPending ? (en ? 'Checking…' : '签到中…') : (en ? 'Check in' : '签到')}
          </Button>
        )}
        <Button asChild variant="ghost" size="sm" className="home-checkin-more">
          <Link to="/me" search={{ tab: 'points' }}>
            {en ? 'XP details' : '经验明细'}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
      <Dialog open={postcardOpen} onOpenChange={setPostcardOpen}>
        <DialogContent className="max-w-[calc(100vw-2rem)] p-3 sm:max-w-[420px] sm:p-4">
          <DialogHeader>
            <DialogTitle className="sr-only">{en ? 'Daily postcard' : '今日明信片'}</DialogTitle>
            <DialogDescription className="sr-only">
              {en ? 'A small card earned by checking in today.' : '今天签到后收到的一张明信片。'}
            </DialogDescription>
          </DialogHeader>
          <div className="checkin-postcard">
            <div className="checkin-postcard-top">
              <span>RUBBISH · {en ? 'TODAY' : '今日签'}</span>
              <span>{dailyDateLabel(today, en)}</span>
            </div>
            <blockquote className="checkin-postcard-quote">{quote.text}</blockquote>
            <p className="checkin-postcard-source">{quote.author}《{quote.source}》</p>
            <div className="checkin-postcard-foot">
              <span>{en ? `Day ${streak}` : `连续 ${streak} 天`}</span>
              <span>{en ? `${data.total_checkins ?? 0} check-ins` : `累计 ${data.total_checkins ?? 0} 次`}</span>
            </div>
          </div>
          <div className="flex justify-end pt-1">
            <Button size="sm" variant="outline" onClick={() => setPostcardOpen(false)}>
              {en ? 'Keep it' : '收好'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  )
}
