import { feedbackEnabled } from '@/components/growth/xp-bubble'
import { useEffect, useState } from 'react'
import { createFileRoute, Link, useNavigate, useSearch } from '@tanstack/react-router'
import { AxiosError } from 'axios'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useLang } from '@/lib/i18n'
import { extractError, safeInternalPath } from '@/lib/utils'
import { authRedirectSearch, normalizeAuthRedirect } from '@/lib/auth-redirect'
import { isTwoFactorRequired } from '@/lib/types'
import { useLogin, useRequestEmailCode, useVerifyEmailCode, useTwoFactorLogin } from '@/hooks/api/use-auth'
import { Button } from '@/components/ui/button'
import { AccountPage } from '@/components/layout/account-page'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { PasswordInput } from '@/components/common/password-input'
import { presenceClass, usePresence } from '@/hooks/use-presence'

export const Route = createFileRoute('/login')({
  component: LoginPage,
})

type LoginMode = 'password' | 'email-code'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 英文界面下不要把后端的英文/中文 detail 原样抖出来；按状态码给人话。 */
function loginFailure(err: unknown, en: boolean, fallbackZh: string, fallbackEn: string): string {
  const status = err instanceof AxiosError ? err.response?.status : undefined
  if (en) {
    if (status === 401) return 'Wrong username or password.'
    if (status === 403) return 'This account cannot sign in right now.'
    if (status === 429) return 'Too many attempts. Wait a minute and try again.'
    if (status && status >= 500) return 'The service is having trouble. Try again shortly.'
  }
  return extractError(err, en ? fallbackEn : fallbackZh)
}

function LoginPage() {
  const navigate = useNavigate()
  const en = useLang() === 'en'
  const t = en
    ? {
        success: 'Signed in',
        twoFactorTitle: 'Two-step verification',
        twoFactorNote: 'Enter the 6-digit code from your authenticator app, or one unused recovery code.',
        code: 'Code',
        verifying: 'Verifying…',
        verifyAndSignIn: 'Verify and sign in',
        backToLogin: 'Back to sign in',
        loginTitle: 'Sign in',
        loginNote: 'An email code or a password — either works.',
        tabsLabel: 'Sign-in method',
        tabPassword: 'Password',
        tabEmailCode: 'Email code',
        redirectNote: 'After signing in you return to the address you opened.',
        username: 'Username or email',
        usernameMissing: 'Enter your username or email.',
        password: 'Password',
        passwordMissing: 'Enter your password.',
        forgot: 'Forgot password?',
        signingIn: 'Signing in…',
        signIn: 'Sign in',
        email: 'Account email',
        invalidEmail: 'That email address does not look right. Check it and try again.',
        emailRequired: 'Enter the email address you registered with.',
        resendIn: (seconds: number) => `Resend in ${seconds}s`,
        sending: 'Sending…',
        resend: 'Resend',
        getCode: 'Get code',
        codeLabel: '6-digit code',
        codeMissing: 'Enter the code from your inbox.',
        codeSentTitle: 'Code sent',
        codeSentNote: 'Check your inbox (valid for 10 minutes; look in spam too).',
        sendFailed: 'Could not send the code. Try again shortly.',
        codeInvalid: 'That code is invalid or expired. Request a new one.',
        codeWrong: 'That code is incorrect. Try again.',
        sessionExpired: 'This verification session expired. Sign in again.',
        verifyFailed: 'Verification failed. Try again.',
        noCodeHint: 'No email? Check spam; you can resend after 60 seconds. Staff will never ask you for a code.',
        or: 'or',
        sso: 'Sign in with SSO',
        noAccount: 'No account yet?',
        register: 'Create one',
        restoreHint: 'Deleted your account by mistake?',
        restore: 'Restore in the browser where you deleted it',
        oidcInvalid: 'The OIDC provider is not configured correctly.',
        loginFailed: 'Sign-in failed. Check your username and password.',
        passwordLoginFailed: 'Sign-in failed. Try again shortly.',
      }
    : {
        success: '登录成功',
        twoFactorTitle: '两步验证',
        twoFactorNote: '输入身份验证器 App 中的 6 位验证码，或一个未使用的恢复码。',
        code: '验证码',
        verifying: '验证中…',
        verifyAndSignIn: '验证并登录',
        backToLogin: '返回重新登录',
        loginTitle: '登录',
        loginNote: '邮箱验证码，或者密码，都行。',
        tabsLabel: '登录方式',
        tabPassword: '密码登录',
        tabEmailCode: '邮箱验证码',
        redirectNote: '登录后会回到你刚才打开的地址。',
        username: '用户名或邮箱',
        usernameMissing: '请填写用户名或邮箱',
        password: '密码',
        passwordMissing: '请填写密码',
        forgot: '忘记密码？',
        signingIn: '登录中…',
        signIn: '登录',
        email: '注册邮箱',
        invalidEmail: '邮箱格式不正确，请检查后再填',
        emailRequired: '请先输入注册邮箱',
        resendIn: (seconds: number) => `${seconds}s 后重发`,
        sending: '发送中…',
        resend: '重新发送',
        getCode: '获取验证码',
        codeLabel: '6 位验证码',
        codeMissing: '请填写邮箱里的 6 位验证码',
        codeSentTitle: '验证码已发送',
        codeSentNote: '请查收邮箱（10 分钟内有效，注意垃圾邮件箱）',
        sendFailed: '发送失败，请稍后再试',
        codeInvalid: '验证码无效或已过期，请重新获取',
        codeWrong: '验证码错误，请重试',
        sessionExpired: '验证会话已过期，请重新登录',
        verifyFailed: '验证失败，请重试',
        noCodeHint: '没收到？检查垃圾邮件箱；60 秒后可重新发送。站务不会向你索要验证码。',
        or: '或',
        sso: '使用 SSO 登录',
        noAccount: '没有账号？',
        register: '注册',
        restoreHint: '误注销了账号？',
        restore: '在注销前的浏览器恢复',
        oidcInvalid: 'OIDC provider 配置无效',
        loginFailed: '登录失败，请检查用户名与密码',
        passwordLoginFailed: '登录失败，请稍后再试',
      }
  const search = useSearch({ strict: false }) as { redirect?: string }
  const redirect = normalizeAuthRedirect(search.redirect)
  const redirectSearch = authRedirectSearch(redirect)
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
  const formErrorPresence = usePresence(formError)
  const emailErrorPresence = usePresence(emailError)
  const codeErrorPresence = usePresence(codeError)

  useEffect(() => {
    setFormError(null)
    setEmailError(null)
    setCodeError(null)
  }, [en])

  // 倒计时放在 effect 里，组件卸载或重新发送时能清掉旧 timer，
  // 不会留下一个继续 setState 的后台 interval。
  useEffect(() => {
    if (resendIn <= 0) return
    const timer = window.setTimeout(() => setResendIn((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [resendIn])

  const afterLogin = () => {
    toast.success(feedbackEnabled() ? (en ? 'Welcome back. Thanks for being here.' : '欢迎回来，感谢你对社区的支持。') : t.success, { id: 'signed-in' })
    const destination = new URL(safeInternalPath(redirect, '/me'), window.location.origin)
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
      setFormError(loginFailure(err, en, t.loginFailed, t.passwordLoginFailed))
      document.getElementById('password')?.focus()
    }
  }

  // 发送验证码 → 倒计时 60 秒（与后端节流窗口一致）
  const onSendCode = async () => {
    if (!emailValid) {
      setEmailError(email.trim() ? t.invalidEmail : t.emailRequired)
      document.getElementById('email-code-address')?.focus()
      return
    }
    setEmailError(null)
    try {
      await sendCodeMut.mutateAsync(email.trim())
      setCodeSent(true)
      setResendIn(60)
      toast.success(t.codeSentTitle, { description: t.codeSentNote })
    } catch (err) {
      setEmailError(loginFailure(err, en, t.sendFailed, 'Could not send the code. Try again shortly.'))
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
          ? t.codeInvalid
          : loginFailure(err, en, t.passwordLoginFailed, 'Sign-in failed. Try again shortly.'),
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
          setFormError(t.sessionExpired)
          return
        }
        setFormError(t.codeWrong)
        document.getElementById('totp-code')?.focus()
        return
      }
      setFormError(loginFailure(err, en, t.verifyFailed, 'Verification failed. Try again.'))
    }
  }

  // OIDC SSO redirect: open /api/auth/oidc/{provider}/login directly.
  // The provider is checked against an allowlist so a polluted env var
  // cannot redirect the user to an attacker-controlled IdP.
  const OIDC_PROVIDERS = ['google', 'github', 'keycloak', 'generic'] as const
  const onOidcLogin = () => {
    const provider = import.meta.env.VITE_OIDC_PROVIDER ?? 'google'
    if (!OIDC_PROVIDERS.includes(provider as (typeof OIDC_PROVIDERS)[number])) {
      toast.error(t.oidcInvalid)
      return
    }
    window.location.assign(`${api.defaults.baseURL}/auth/oidc/${provider}/login`)
  }

  const oidcEnabled = import.meta.env.VITE_OIDC_ENABLED === 'true'

  // --- 第二步：两步验证 ---
  if (pendingToken) {
    return (
      <AccountPage title={t.twoFactorTitle} note={<>{t.twoFactorNote}</>}>
          <div>
            <form onSubmit={onSubmitTwoFactor} className="space-y-4">
              {formErrorPresence.present ? (
                <p role="alert" className={`rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive ${presenceClass(formErrorPresence.leaving)}`}>
                  {formErrorPresence.present}
                </p>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="totp-code">{t.code}</Label>
                <Input
                  id="totp-code"
                  value={totpCode}
                  onChange={(e) => { setTotpCode(e.target.value); setFormError(null) }}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  placeholder={en ? '123456 or xxxx-xxxx-xxxx' : '123456 或 xxxx-xxxx-xxxx'}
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
                {twoFactorMut.isPending ? t.verifying : t.verifyAndSignIn}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => setPendingToken(null)}
              >
                {t.backToLogin}
              </Button>
            </form>
          </div>
    </AccountPage>
    )
  }

  return (
    <AccountPage title={t.loginTitle} note={<>{t.loginNote}</>}>
          <div>
          {/* 登录方式切换：验证码登录给记不住密码的读者；密码登录保留给
              老用户与密码管理器用户。 */}
          <div
            className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            role="tablist"
            aria-label={t.tabsLabel}
          >
            {(
              [
                { key: 'password', label: t.tabPassword },
                { key: 'email-code', label: t.tabEmailCode },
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
              {redirect && <p className="text-sm text-muted-foreground">{t.redirectNote}</p>}
              {formErrorPresence.present ? (
                <p
                  role="alert"
                  data-testid="login-form-error"
                  className={`rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive ${presenceClass(formErrorPresence.leaving)}`}
                >
                  {formErrorPresence.present}
                </p>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="username">{t.username}</Label>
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
                    {t.usernameMissing}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">{t.password}</Label>
                  <Link
                    to="/forgot-password"
                    search={redirectSearch}
                    className="text-xs text-muted-foreground hover:text-primary"
                  >
                    {t.forgot}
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
                    {t.passwordMissing}
                  </p>
                ) : null}
              </div>
              <Button
                type="submit"
                className="w-full max-sm:h-11"
                disabled={loginMut.isPending}
              >
                {loginMut.isPending ? t.signingIn : t.signIn}
              </Button>
            </form>
          ) : (
            <form onSubmit={onVerifyCode} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email-code-address">{t.email}</Label>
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
                      ? t.resendIn(resendIn)
                      : sendCodeMut.isPending
                        ? t.sending
                        : codeSent
                          ? t.resend
                          : t.getCode}
                  </Button>
                </div>
                {emailErrorPresence.present ? (
                  <p id="email-code-address-error" role="alert" className={`text-xs text-destructive ${presenceClass(emailErrorPresence.leaving)}`}>
                    {emailErrorPresence.present}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="email-code-value">{t.codeLabel}</Label>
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
                {codeErrorPresence.present ? (
                  <p id="email-code-value-error" role="alert" className={`text-xs text-destructive ${presenceClass(codeErrorPresence.leaving)}`}>
                    {codeErrorPresence.present}
                  </p>
                ) : null}
              </div>
              <Button
                type="submit"
                className="w-full max-sm:h-11"
                disabled={verifyCodeMut.isPending || !codeSent || !emailValid || code.length < 6}
              >
                {verifyCodeMut.isPending ? t.verifying : codeSent ? t.verifyAndSignIn : t.getCode}
              </Button>
              <p className="text-xs text-muted-foreground">
                {t.noCodeHint}
              </p>
            </form>
          )}

          {oidcEnabled && (
            <>
              <div className="my-4 flex items-center gap-2 text-xs text-muted-foreground">
                <Separator className="flex-1" />
                {t.or}
                <Separator className="flex-1" />
              </div>
              <Button variant="outline" className="w-full max-sm:h-11" onClick={onOidcLogin}>
                {t.sso}
              </Button>
            </>
          )}

          <p className="mt-4 text-center text-sm text-muted-foreground">
            {t.noAccount}{' '}
            <Link to="/register" search={redirectSearch} className="text-primary hover:underline">
              {t.register}
            </Link>
          </p>
          <p className="mt-2 text-center text-xs text-muted-foreground">
            {t.restoreHint}{' '}
            <Link to="/restore-account" className="text-primary hover:underline">
              {t.restore}
            </Link>
          </p>
        </div>
    </AccountPage>
  )
}
