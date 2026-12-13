import { useEffect, useState } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { AxiosError } from 'axios'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useLang } from '@/lib/i18n'
import { ACCOUNT_PAGE_META, usePageMeta } from '@/lib/page-meta'
import { extractError, safeInternalPath } from '@/lib/utils'
import { isTwoFactorRequired } from '@/lib/types'
import { useLogin, useRequestEmailCode, useVerifyEmailCode, useTwoFactorLogin } from '@/hooks/api/use-auth'
import { Button } from '@/components/ui/button'
import { AccountPage } from '@/components/layout/account-page'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { PasswordInput } from '@/components/common/password-input'

export const Route = createFileRoute('/login')({
  component: LoginPage,
})

type LoginMode = 'password' | 'email-code'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function LoginPage() {
  usePageMeta(ACCOUNT_PAGE_META.login)
  const navigate = useNavigate()
  const en = useLang() === 'en'
  const search = useSearch({ strict: false }) as { redirect?: string }
  const loginMut = useLogin()
  const twoFactorMut = useTwoFactorLogin()
  const sendCodeMut = useRequestEmailCode()
  const verifyCodeMut = useVerifyEmailCode()
  const [mode, setMode] = useState<LoginMode>('password')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // 邮箱验证码登录状态
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [resendIn, setResendIn] = useState(0)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [codeError, setCodeError] = useState<string | null>(null)

  // 非 null = 凭据已通过，等待第二因子（TOTP / 恢复码）
  const [pendingToken, setPendingToken] = useState<string | null>(null)
  const [totpCode, setTotpCode] = useState('')

  const emailValid = EMAIL_RE.test(email.trim())

  // 倒计时放在 effect 里，组件卸载或重新发送时能清掉旧 timer，
  // 不会留下一个继续 setState 的后台 interval。
  useEffect(() => {
    if (resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [resendIn])

  const afterLogin = () => {
    toast.success('登录成功')
    const destination = new URL(safeInternalPath(search.redirect), window.location.origin)
    void navigate({ href: destination.pathname + destination.search + destination.hash, replace: true })
  }

  const usernameMissing = !username.trim()
  const passwordMissing = !password

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAttempted(true)
    setFormError(null)
    if (usernameMissing || passwordMissing) {
      const target = usernameMissing ? 'username' : 'password'
      document.getElementById(target)?.focus()
      return
    }
    try {
      const result = await loginMut.mutateAsync({ username, password })
      if (isTwoFactorRequired(result)) {
        setPendingToken(result.pending_token)
        setTotpCode('')
        return
      }
      afterLogin()
    } catch (err) {
      setFormError(extractError(err, '登录失败，请检查用户名与密码'))
      document.getElementById('password')?.focus()
    }
  }

  // 发送验证码 → 倒计时 60 秒（与后端节流窗口一致）
  const onSendCode = async () => {
    if (!emailValid) {
      setEmailError(email.trim() ? '邮箱格式不正确，请检查后再填' : '请先输入注册邮箱')
      document.getElementById('email-code-address')?.focus()
      return
    }
    setEmailError(null)
    try {
      await sendCodeMut.mutateAsync(email.trim())
      setCodeSent(true)
      setResendIn(60)
      toast.success('验证码已发送', { description: '请查收邮箱（10 分钟内有效，注意垃圾邮件箱）' })
    } catch (err) {
      setEmailError(extractError(err, '发送失败，请稍后再试'))
      document.getElementById('email-code-address')?.focus()
    }
  }

  const onVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault()
    setCodeError(null)
    try {
      const data = await verifyCodeMut.mutateAsync({ email: email.trim(), code: code.trim() })
      if (isTwoFactorRequired(data)) {
        setPendingToken(data.pending_token)
        setTotpCode('')
        setMode('password')
        return
      }
      afterLogin()
    } catch (err) {
      const status = err instanceof AxiosError ? err.response?.status : undefined
      setCodeError(
        status === 401
          ? '验证码无效或已过期，请重新获取'
          : extractError(err, '登录失败，请稍后再试'),
      )
      document.getElementById('email-code-value')?.focus()
    }
  }

  const onSubmitTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pendingToken) return
    setFormError(null)
    try {
      await twoFactorMut.mutateAsync({
        pending_token: pendingToken,
        code: totpCode,
      })
      afterLogin()
    } catch (err) {
      const status =
        err instanceof AxiosError ? err.response?.status : undefined
      if (status === 401) {
        const detail =
          err instanceof AxiosError
            ? (err.response?.data as { detail?: string })?.detail
            : undefined
        if (detail?.includes('session')) {
          setPendingToken(null)
          setFormError('验证会话已过期，请重新登录')
          return
        }
        setFormError('验证码错误，请重试')
        document.getElementById('totp-code')?.focus()
        return
      }
      setFormError(extractError(err, '验证失败，请重试'))
    }
  }

  // OIDC SSO redirect: open /api/auth/oidc/{provider}/login directly.
  // The provider is checked against an allowlist so a polluted env var
  // cannot redirect the user to an attacker-controlled IdP.
  const OIDC_PROVIDERS = ['google', 'github', 'keycloak', 'generic'] as const
  const onOidcLogin = () => {
    const provider = import.meta.env.VITE_OIDC_PROVIDER ?? 'google'
    if (!OIDC_PROVIDERS.includes(provider as (typeof OIDC_PROVIDERS)[number])) {
      toast.error('OIDC provider 配置无效')
      return
    }
    window.location.href = `${api.defaults.baseURL}/auth/oidc/${provider}/login`
  }

  const oidcEnabled = import.meta.env.VITE_OIDC_ENABLED === 'true'

  // --- 第二步：两步验证 ---
  if (pendingToken) {
    return (
      <AccountPage title="两步验证" note={<>
              输入身份验证器 App 中的 6 位验证码，或一个未使用的恢复码。
            </>}>
          <div>
            <form onSubmit={onSubmitTwoFactor} className="space-y-4">
              {formError ? (
                <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {formError}
                </p>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="totp-code">验证码</Label>
                <Input
                  id="totp-code"
                  value={totpCode}
                  onChange={(e) => { setTotpCode(e.target.value); setFormError(null) }}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  placeholder="123456 或 xxxx-xxxx-xxxx"
                  autoFocus
                  required
                  minLength={6}
                />
              </div>
              <Button
                type="submit"
                className="w-full"
                disabled={twoFactorMut.isPending || totpCode.trim().length < 6}
                data-testid="confirm-2fa"
              >
                {twoFactorMut.isPending ? '验证中…' : '验证并登录'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => setPendingToken(null)}
              >
                返回重新登录
              </Button>
            </form>
          </div>
    </AccountPage>
    )
  }

  return (
    <AccountPage title="登录" note={<>邮箱验证码，或者密码，都行。</>}>
          <div>
          {/* 登录方式切换：验证码登录给记不住密码的读者；密码登录保留给
              老用户与密码管理器用户。 */}
          <div
            className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            role="tablist"
            aria-label="登录方式"
          >
            {(
              [
                { key: 'password', label: '密码登录' },
                { key: 'email-code', label: '邮箱验证码' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={mode === t.key}
                onClick={() => {
                  setMode(t.key)
                  setAttempted(false)
                  setFormError(null)
                  setEmailError(null)
                  setCodeError(null)
                }}
                className={cn(
                  'rounded-md py-1.5 text-sm font-medium transition-colors max-sm:min-h-11',
                  mode === t.key
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {mode === 'password' ? (
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              {search.redirect && <p className="text-sm text-muted-foreground">{en ? "After signing in you return to the address you opened." : "登录后会回到你刚才打开的地址。"}</p>}
              {formError ? (
                <p
                  role="alert"
                  data-testid="login-form-error"
                  className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                >
                  {formError}
                </p>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="username">用户名或邮箱</Label>
                <Input
                  id="username"
                  value={username}
                  onChange={(e) => { setUsername(e.target.value); setFormError(null) }}
                  autoComplete="username"
                  required
                  aria-invalid={attempted && usernameMissing}
                  aria-describedby={attempted && usernameMissing ? 'username-error' : undefined}
                  className="max-sm:h-11"
                />
                {attempted && usernameMissing ? (
                  <p id="username-error" role="alert" className="text-xs text-destructive">
                    {en ? 'Enter your username or email.' : '请填写用户名或邮箱'}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">密码</Label>
                  <Link
                    to="/forgot-password"
                    className="text-xs text-muted-foreground hover:text-primary"
                  >
                    忘记密码？
                  </Link>
                </div>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setFormError(null) }}
                  autoComplete="current-password"
                  required
                  aria-invalid={attempted && passwordMissing}
                  aria-describedby={attempted && passwordMissing ? 'password-error' : undefined}
                  className="max-sm:h-11"
                />
                {attempted && passwordMissing ? (
                  <p id="password-error" role="alert" className="text-xs text-destructive">
                    {en ? 'Enter your password.' : '请填写密码'}
                  </p>
                ) : null}
              </div>
              <Button
                type="submit"
                className="w-full max-sm:h-11"
                disabled={loginMut.isPending}
              >
                {loginMut.isPending ? '登录中…' : '登录'}
              </Button>
            </form>
          ) : (
            <form onSubmit={onVerifyCode} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email-code-address">注册邮箱</Label>
                <div className="flex gap-2">
                  <Input
                    id="email-code-address"
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setEmailError(null); setCodeError(null) }}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                    aria-invalid={Boolean(emailError)}
                    aria-describedby={emailError ? 'email-code-address-error' : undefined}
                    className="max-sm:h-11"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onSendCode}
                    disabled={sendCodeMut.isPending || resendIn > 0}
                    className="shrink-0 max-sm:h-11"
                  >
                    {resendIn > 0
                      ? `${resendIn}s 后重发`
                      : sendCodeMut.isPending
                        ? '发送中…'
                        : codeSent
                          ? '重新发送'
                          : '获取验证码'}
                  </Button>
                </div>
                {emailError ? (
                  <p id="email-code-address-error" role="alert" className="text-xs text-destructive">
                    {emailError}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="email-code-value">6 位验证码</Label>
                <Input
                  id="email-code-value"
                  value={code}
                  onChange={(e) => { setCode(e.target.value); setCodeError(null) }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  maxLength={6}
                  required
                  aria-invalid={Boolean(codeError)}
                  aria-describedby={codeError ? 'email-code-value-error' : undefined}
                  className="max-sm:h-11"
                />
                {codeError ? (
                  <p id="email-code-value-error" role="alert" className="text-xs text-destructive">
                    {codeError}
                  </p>
                ) : null}
              </div>
              <Button
                type="submit"
                className="w-full max-sm:h-11"
                disabled={verifyCodeMut.isPending || !codeSent || !emailValid || code.length < 6}
              >
                {verifyCodeMut.isPending ? '验证中…' : codeSent ? '验证并登录' : '请先获取验证码'}
              </Button>
              <p className="text-xs text-muted-foreground">
                没收到？检查垃圾邮件箱；60 秒后可重新发送。站务不会向你索要验证码。
              </p>
            </form>
          )}

          {oidcEnabled && (
            <>
              <div className="my-4 flex items-center gap-2 text-xs text-muted-foreground">
                <Separator className="flex-1" />
                或
                <Separator className="flex-1" />
              </div>
              <Button variant="outline" className="w-full max-sm:h-11" onClick={onOidcLogin}>
                使用 SSO 登录
              </Button>
            </>
          )}

          <p className="mt-4 text-center text-sm text-muted-foreground">
            没有账号？{' '}
            <Link to="/register" className="text-primary hover:underline">
              注册
            </Link>
          </p>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            误注销了账号？{' '}
            <Link to="/restore-account" className="text-primary hover:underline">
              在注销前的浏览器恢复
            </Link>
          </p>
        </div>
    </AccountPage>
  )
}
