/**
 * Cookie consent banner — GDPR / ePrivacy lite.
 *
 * Three-state policy stored in localStorage:
 *   - "accepted"  → user accepted all non-essential cookies
 *   - "essential"  → user opted out of non-essential cookies
 *   - unset       → banner is shown; no decision yet
 *
 * Non-essential cookies in this app:
 *   - csrf (set by backend on first GET; same-origin, JS-readable so
 *     double-submit middleware can compare it to X-CSRF-Token header)
 *
 * Essential cookies (always on, not gated by this banner):
 *   - rubbish_refresh_token (httpOnly, server-side)
 *   - rubbish_csrf (when backend csrf middleware is enabled)
 *   - rubbish_tenant (when tenancy middleware runs)
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/i18n'

type ConsentValue = 'accepted' | 'essential'

const CONSENT_KEY = 'rubbish_cookie_consent'

function readConsent(): ConsentValue | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY)
    if (raw === 'accepted' || raw === 'essential') return raw
  } catch {
    // localStorage can be unavailable (private mode, disabled).
    // Fall back to a no-banner state rather than crashing the app.
  }
  return null
}

function writeConsent(value: ConsentValue): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, value)
  } catch {
    // ignore
  }
}

export function CookieBanner() {
  const lang = useLang()
  const en = lang === 'en'
  // null = undecided (show banner), otherwise hide.
  const [consent, setConsent] = useState<ConsentValue | null>(() => readConsent())
  // 有模态弹窗（社区公告）占用视口时先让位：手机上两层浮层同时压屏，
  // 首屏会被遮死。弹窗关掉后再问。
  const [blocked, setBlocked] = useState(false)

  // Cross-tab sync: if another tab sets a decision, hide here too.
  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key !== CONSENT_KEY) return
      setConsent(readConsent())
    }
    function onModal(e: Event) {
      setBlocked(Boolean((e as CustomEvent<boolean>).detail))
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('rubbish:modal', onModal)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('rubbish:modal', onModal)
    }
  }, [])

  // 桌面端固定压成底栏；此时页面滚动在 body，给 body 留出等高空白，
  // 最后一条内容仍能滚到条上方。手机端同样固定底部，但不再插入文档流，
  // 避免能力探测返回后横幅出现、把整页内容向下顶 78px 造成 CLS。
  useEffect(() => {
    if (consent !== null || blocked) return
    if (typeof window.matchMedia !== 'function' || !window.matchMedia('(min-width: 768px)').matches) {
      return
    }
    const previous = document.body.style.paddingBottom
    document.body.style.paddingBottom = '64px'
    return () => {
      document.body.style.paddingBottom = previous
    }
  }, [consent, blocked])

  if (consent !== null || blocked) return null

  const accept = () => {
    writeConsent('accepted')
    setConsent('accepted')
  }
  const essentialOnly = () => {
    writeConsent('essential')
    setConsent('essential')
  }

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label={en ? 'Cookie consent' : 'Cookie 使用同意'}
      data-testid="cookie-banner"
      className="reader-cookie fixed inset-x-0 bottom-0 z-40 mx-3 mb-[calc(8px+env(safe-area-inset-bottom))] overflow-hidden rounded-lg border bg-background/95 px-3 py-2 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur md:mx-0 md:mb-0 md:rounded-none md:border-x-0 md:border-b-0 md:px-6 md:py-2"
    >
      <div className="flex flex-nowrap items-center gap-2 md:justify-between md:gap-4">
        <div className="cookie-notice-text min-w-0 flex-1 text-xs leading-relaxed text-foreground/90">
          <p className="text-[12px] font-medium leading-tight md:hidden">
            {en ? 'Essential cookies' : '必要 Cookie'}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground md:hidden">
            {en ? 'Sign-in and antiforgery only. No ads, no tracking.' : '保持登录与防伪造；无广告追踪。'}
          </p>
          <p className="hidden text-[11px] leading-4 text-muted-foreground md:block">
            <span className="font-medium text-foreground">{en ? 'Essential cookies: ' : '必要 Cookie：'}</span>
            {en
              ? 'sign-in and cross-site forgery protection. No ads, no third-party tracking. '
              : '用于保持登录与防跨站伪造；本站无广告、无第三方追踪。'}
            <a href="/privacy" className="font-medium text-primary underline underline-offset-2 hover:text-foreground">
              {en ? 'Privacy policy' : '隐私政策'}
            </a>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 shrink-0 px-2 text-[11px] md:h-9 md:px-3 md:text-xs"
            onClick={essentialOnly}
            data-testid="cookie-banner-essential"
          >
            {en ? 'Essential' : '仅必要'}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 shrink-0 px-2 text-[11px] md:h-9 md:px-3 md:text-xs"
            onClick={accept}
            data-testid="cookie-banner-accept"
          >
            {en ? 'Accept' : '全部接受'}
          </Button>
        </div>
      </div>
    </div>
  )
}
