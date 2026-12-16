import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { Link, useLocation } from '@tanstack/react-router'
import { ArrowRight, Compass, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'

const KEY = 'rubbish.onboarding.v2'

/** 首次使用手把手引导：可跳过，只在本机显示一次。 */
export function OnboardingTour() {
  const { isAuthenticated } = useAuth()
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [pickError, setPickError] = useState('')
  const facetsQ = useQuery<{ tags?: { value: string; count: number }[] }>({
    queryKey: ['catalog', 'facets', 'onboarding-interests'],
    queryFn: async () => (await api.get('/catalog/facets')).data,
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  })
  const location = useLocation()

  useEffect(() => {
    try { setOpen(localStorage.getItem(KEY) !== 'done') } catch { /* 隐私模式下忽略 */ }
  }, [])

  const close = () => { try { localStorage.setItem(KEY, 'done') } catch { /* ignore */ } setOpen(false) }

  // 不在表单和后台这些“正在办事”的页面弹浮层：
  // 用户此刻要看输入框和按钮，引导卡不能压住正文。
  const meSettings =
    location.pathname === '/me' &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('tab') === 'settings'
  const busy =
    meSettings ||
    ['/admin', '/editor', '/submissions/new', '/review', '/login', '/register'].some(
      (prefix) => location.pathname === prefix || location.pathname.startsWith(prefix + '/'),
    )
  if (!open || busy) return null

  const steps: { title: string; body: string; to: string; label: string; pick?: boolean }[] = [
    {
      title: '先认一下六个入口',
      body: '首页看全站，作品放长文，合集顺着读，主题论坛用来说话，怎么用有地图，我的放自己的东西。找不到就点「怎么用」。',
      to: '/guide',
      label: '打开怎么用',
    },
    ...(isAuthenticated
      ? [
          {
            title: '选 3 个感兴趣的话题',
            body: '挑几个你想看的方向，首页推荐会从这些话题开始。之后随时可以调整。',
            to: '/explore',
            label: '看推荐',
            pick: true,
          },
        ]
      : []),
    {
      title: '三分钟走一遍',
      body: '「先走一遍」里有四步入口和全站地图，第一次来照着走，不会迷路。',
      to: '/guide',
      label: '开始上手',
    },
    {
      title: isAuthenticated ? '想发东西，先分清长短' : '登录后即可发布',
      body: '写主题帖，去「主题论坛」：正文会自动保存，分区可留空由系统归类；命中边界的主题帖会进入人工核验并显示预计时间。完整长文去「写一篇」。都不申请资格、不收费。',
      to: isAuthenticated ? '/forum' : '/login',
      label: isAuthenticated ? '去主题论坛' : '去登录',
    },
    {
      title: '边界先看清',
      body: '这里不做学术评价，也不出具职称、学分、学历或公开证明；虚构要标注，真人隐私不碰。',
      to: '/about',
      label: '看站点性质',
    },
  ]
  const current = steps[Math.min(step, steps.length - 1)]
  const tagOptions = [...(facetsQ.data?.tags ?? [])]
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'zh-CN'))
    .slice(0, 16)
  const togglePick = (value: string) => {
    setPickError('')
    setSelected((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : prev.length >= 10 ? prev : [...prev, value],
    )
  }
  const saveInterests = async () => {
    if (selected.length < 3) {
      setPickError('至少选 3 个话题再继续')
      return false
    }
    try {
      await api.put('/gamification/interests', { tags: selected })
      return true
    } catch (e: any) {
      setPickError(e?.response?.data?.detail ?? '保存失败，请稍后再试')
      return false
    }
  }

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] left-3 z-40 sm:left-auto sm:right-6 sm:bottom-20 inline-flex items-center gap-1.5 rounded-full border bg-background/95 px-3 py-1.5 text-xs font-medium shadow-md backdrop-blur transition-colors hover:bg-muted"
        aria-label="打开新手指引"
      >
        <Compass className="h-3.5 w-3.5" />
        新手指引
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
          {step + 1}/{steps.length}
        </span>
      </button>
    )
  }

  return (
    <div className="fixed inset-x-3 bottom-[calc(9rem+env(safe-area-inset-bottom))] z-40 rounded-xl border bg-background p-4 shadow-xl sm:inset-x-auto sm:right-6 sm:bottom-20 sm:w-80">
      <button className="absolute right-3 top-3 text-muted-foreground" onClick={close} aria-label="关闭引导"><X className="h-4 w-4" /></button>
      <p className="text-xs text-muted-foreground">首次使用 · {step + 1}/{steps.length}</p>
      <h3 className="mt-1 text-base font-semibold">{current.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{current.body}</p>
      {current.pick ? (
        <div className="mt-3">
          <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
            {tagOptions.length === 0 ? (
              <span className="text-xs text-muted-foreground">话题加载中…</span>
            ) : (
              tagOptions.map((t) => {
                const on = selected.includes(t.value)
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => togglePick(t.value)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}
                  >
                    {t.value}
                  </button>
                )
              })
            )}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">已选 {selected.length}/3（最多 10 个）</p>
          {pickError ? <p className="mt-1 text-xs text-destructive">{pickError}</p> : null}
        </div>
      ) : null}
      <div className="mt-4 flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={close}>下次再说</Button>
        <div className="flex gap-2">
          <Link to={current.to} onClick={close}><Button variant="outline" size="sm">{current.label}</Button></Link>
          {current.pick ? (
            <Button
              size="sm"
              onClick={async () => {
                if (await saveInterests()) setStep(step + 1)
              }}
            >
              保存并继续 <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : step < steps.length - 1 ? (
            <Button size="sm" onClick={() => setStep(step + 1)}>下一步 <ArrowRight className="h-3.5 w-3.5" /></Button>
          ) : (
            <Button size="sm" onClick={close}>知道了</Button>
          )}
        </div>
      </div>
    </div>
  )
}
