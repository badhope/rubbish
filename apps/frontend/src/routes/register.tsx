import { useEffect, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { RegistrationConsent, agreementKey } from '@/components/auth/registration-agreement'
import { AxiosError } from 'axios'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useRegister } from '@/hooks/api/use-auth'
import { useCapabilities } from '@/hooks/use-capabilities'
import { api } from '@/lib/api'
import { authRedirectSearch, normalizeAuthRedirect } from '@/lib/auth-redirect'
import { Button } from '@/components/ui/button'
import { AccountPage } from '@/components/layout/account-page'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/common/password-input'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const REGISTER_DRAFT_KEY = 'rubbish-register-draft'

// 刷新页面不该把「验证码已发送」和倒计时一起丢掉：用户会以为没发出去、反复点，
// 撞上 45 秒冷却就卡死。这里只记邮箱和发送时间，密码一类从不落盘。
function readRegisterDraft(): { email?: string; codeSentAt?: number } {
  try {
    const raw = sessionStorage.getItem(REGISTER_DRAFT_KEY)
    if (!raw) return {}
    const draft = JSON.parse(raw)
    if (typeof draft?.email !== 'string') return {}
    const { email, codeSentAt } = draft
    return Number.isFinite(codeSentAt) && codeSentAt > Date.now() - 60_000 && codeSentAt <= Date.now()
      ? { email, codeSentAt }
      : { email }
  } catch {
    return {}
  }
}

function writeRegisterDraft(next: { email?: string; codeSentAt?: number }) {
  try {
    sessionStorage.setItem(REGISTER_DRAFT_KEY, JSON.stringify(next))
  } catch {
    // 隐私模式下 sessionStorage 可能不可写，不影响注册主流程。
  }
}

// jsdom 里没有 scrollIntoView，测试时不因为“滚动到第一个错误”而炸掉；
// 浏览器里仍然滚到字段并聚焦，让用户马上看见问题。
function revealRegistrationTarget(id: string) {
  const target = document.getElementById(id)
  if (!target) return
  target.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  target.focus?.({ preventScroll: true })
}

export const Route = createFileRoute('/register')({
  validateSearch: (search: Record<string, unknown>): { oidc?: string; redirect?: string } => {
    const redirect = normalizeAuthRedirect(search.redirect)
    return {
      ...(typeof search.oidc === 'string' && /^[\w.-]{1,64}$/.test(search.oidc)
        ? { oidc: search.oidc }
        : {}),
      ...(redirect ? { redirect } : {}),
    }
  },
  component: RegisterRoute,
})

function RegisterRoute() {
  const { oidc, redirect } = Route.useSearch()
  return oidc ? <OidcRegistration provider={oidc} /> : <RegisterPage redirect={redirect} />
}

function useAgreementConsent() {
  const [version, setAcceptedVersion] = useState<string | null>(null)
  const [updated, setUpdated] = useState(false)
  function setVersion(value: string | null) {
    setAcceptedVersion(value)
    setUpdated(false)
  }
  const client = useQueryClient()
  function handleVersionError(error: unknown) {
    if (error instanceof AxiosError && error.response?.status === 428) {
      setAcceptedVersion(null)
      setUpdated(true)
      void client.invalidateQueries({ queryKey: agreementKey })
      return true
    }
    return false
  }
  return { version, updated, setVersion, handleVersionError }
}

function OidcRegistration({ provider }: { provider: string }) {
  const consent = useAgreementConsent()
  const [pending, setPending] = useState(false)
  const [attempted, setAttempted] = useState(false)
  async function proceed() {
    if (pending) return
    setAttempted(true)
    if (!consent.version) {
      toast.info('请先阅读两份协议，并在文末点「我已阅读并同意」')
      revealRegistrationTarget('registration-consent')
      return
    }
    setPending(true)
    try {
      const { data } = await api.post<{ authorize_url: string }>(
        `/auth/oidc/${encodeURIComponent(provider)}/registration`,
        { accepted_agreement_version: consent.version },
        { handleErrorInForm: true },
      )
      window.location.assign(data.authorize_url)
    } catch (error) {
      setPending(false)
      if (consent.handleVersionError(error)) return
      toast.error(error instanceof AxiosError && typeof error.response?.data?.detail === 'string'
        ? error.response.data.detail : '暂时无法继续注册，请重试。')
    }
  }
  return (
    <AccountPage title="创建第三方登录账号">
      <RegistrationConsent
        version={consent.version}
        updated={consent.updated}
        invalid={attempted && !consent.version}
        onChange={consent.setVersion}
      />
      <Button className="mt-4 w-full" type="button" disabled={pending} onClick={() => void proceed()}>
        继续第三方注册
      </Button>
    </AccountPage>
  )
}

export function RegisterPage({ redirect }: { redirect?: string } = {}) {
  const redirectSearch = authRedirectSearch(redirect)
  const [draft] = useState(readRegisterDraft)
  const consent = useAgreementConsent()
  const navigate = useNavigate()
  const registerMut = useRegister()
  const capabilities = useCapabilities()
  const rulesReady = Boolean(capabilities.data)
  const emailDelivery = capabilities.data?.email_delivery ?? false
  const emailCodeRequired = capabilities.data?.registration_email_code_required ?? false
  const inviteRequired = capabilities.data?.registration_invite_required ?? false
  // 邮箱验证码本身就是所有权证明；同时弹算术题只会增加无意义的门槛。
  const captchaRequired =
    rulesReady && (capabilities.data?.captcha_required_for_registration ?? true) && !emailCodeRequired
  const [email, setEmail] = useState(() => draft.email ?? '')
  const recipient = useRef(email.trim().toLowerCase())
  const sentTimes = useRef(new Map<string, number>(
    draft.codeSentAt ? [[(draft.email ?? '').trim().toLowerCase(), draft.codeSentAt]] : [],
  ))
  const pendingCodes = useRef(new Set<string>())
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [captcha, setCaptcha] = useState<{ token: string; question: string } | null>(null)
  const [captchaAnswer, setCaptchaAnswer] = useState('')
  const [captchaError, setCaptchaError] = useState(false)
  const [captchaAttempt, setCaptchaAttempt] = useState(0)
  const [emailCode, setEmailCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [codeSent, setCodeSent] = useState(() => Boolean(draft.codeSentAt))
  const [codeSending, setCodeSending] = useState(false)
  const [codeCooldown, setCodeCooldown] = useState(() => {
    const sentAt = draft.codeSentAt
    if (!sentAt) return 0
    return Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000))
  })
  const [attempted, setAttempted] = useState(false)

  const emailValid = EMAIL_RE.test(email.trim())
  const usernameValid = username.trim().length >= 3
  const passwordValid = password.length >= 8
  const confirmValid = confirm.length >= 8
  const passwordsMatch = password === confirm
  const captchaValid = !captchaRequired || (captcha !== null && captchaAnswer.trim() !== '')
  const emailCodeValid = !emailCodeRequired || /^\d{6}$/.test(emailCode.trim())
  const inviteValid = !inviteRequired || inviteCode.trim().length >= 4

  const emailHint = emailValid ? '' : '邮箱格式不正确，请检查后再填'
  const usernameHint = usernameValid ? '' : '用户名至少 3 个字符'
  const passwordHint = passwordValid ? '' : '密码至少 8 位'
  const confirmHint = !confirmValid
    ? '请再次输入密码'
    : passwordsMatch
      ? ''
      : '两次输入的密码不一致'
  const emailCodeHint = !emailCodeRequired
    ? ''
    : emailCode.trim() === ''
      ? '请先获取并填写邮箱验证码'
      : !/^\d{6}$/.test(emailCode.trim())
        ? '邮箱验证码应为 6 位数字'
        : ''
  const inviteHint = !inviteRequired
    ? ''
    : inviteCode.trim() === ''
      ? '请填写读者群里的邀请码'
      : inviteCode.trim().length < 4
        ? '邀请码格式不正确'
        : ''
  const captchaHint = captchaRequired
    ? captchaError
      ? ''
      : captcha === null
        ? '验证码还没加载好，请稍等或刷新页面'
        : captchaAnswer.trim() === ''
          ? '请回答验证码'
          : ''
    : ''

  // 按钮不再因为表单没填完就直接变灰：否则手机上用户只能看到一个点不动的
  // 灰块，不知道是缺验证码、密码不一致，还是协议没确认。提交时按页面顺序
  // 找到第一个问题，滚过去并聚焦，让提示自己说话。
  function firstInvalidFieldId(): string | null {
    if (!emailValid) return 'email'
    if (emailCodeRequired && !/^\d{6}$/.test(emailCode.trim())) return 'email-code'
    if (inviteRequired && inviteCode.trim().length < 4) return 'invite-code'
    if (!usernameValid) return 'username'
    if (!passwordValid) return 'password'
    if (!confirmValid || !passwordsMatch) return 'confirm'
    if (captchaRequired && (!captcha || captchaAnswer.trim() === '')) return 'captcha'
    return null
  }

  useEffect(() => {
    setCaptchaAnswer('')
    if (!captchaRequired) {
      setCaptcha(null)
      setCaptchaError(false)
      return
    }
    let cancelled = false
    setCaptcha(null)
    setCaptchaError(false)
    void api
      .get<{ token: string; question: string }>('/auth/captcha')
      .then((r) => {
        if (!cancelled) {
          setCaptcha(r.data)
          setCaptchaError(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCaptchaError(true)
          toast.error('验证码加载失败，请刷新页面重试')
        }
      })
    return () => {
      cancelled = true
    }
  }, [captchaRequired, captchaAttempt])

  useEffect(() => {
    if (codeCooldown <= 0) return
    const timer = window.setInterval(() => setCodeCooldown((v) => (v <= 1 ? 0 : v - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [codeCooldown])

  function changeEmail(value: string) {
    const key = value.trim().toLowerCase()
    const sentAt = sentTimes.current.get(key)
    if (key !== recipient.current) {
      recipient.current = key
      setEmailCode('')
      setCodeSent(Boolean(sentAt))
      setCodeSending(pendingCodes.current.has(key))
      setCodeCooldown(sentAt ? Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000)) : 0)
    }
    setEmail(value)
    writeRegisterDraft({ email: value, codeSentAt: sentAt })
  }

  const sendEmailCode = async () => {
    if (!emailValid || codeSending || codeCooldown > 0) return
    const key = recipient.current
    if (pendingCodes.current.has(key)) return
    pendingCodes.current.add(key)
    setCodeSending(true)
    try {
      await api.post('/auth/register/email-code/request', { email: email.trim() })
      const now = Date.now()
      sentTimes.current.set(key, now)
      if (recipient.current !== key) return
      setCodeSent(true)
      setCodeCooldown(60)
      writeRegisterDraft({ email: email.trim(), codeSentAt: now })
      toast.success('邮箱验证码已发送，请查收（含垃圾邮件箱，通常 1–2 分钟到）')
    } catch (err) {
      if (recipient.current !== key) return
      const msg =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail ?? '验证码发送失败'
          : '验证码发送失败'
      toast.error(msg)
    } finally {
      pendingCodes.current.delete(key)
      if (recipient.current === key) setCodeSending(false)
    }
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!rulesReady || registerMut.isPending) return
    setAttempted(true)
    const invalidField = firstInvalidFieldId()
    if (invalidField) {
      toast.info(invalidField === 'captcha' && !captcha
        ? '验证码还没加载好，请稍等或刷新页面'
        : '还有必填项没填好，已在表单里标出')
      window.requestAnimationFrame(() => revealRegistrationTarget(invalidField))
      return
    }
    if (!consent.version) {
      toast.info('请先阅读两份协议，并在文末点「我已阅读并同意」')
      window.requestAnimationFrame(() => revealRegistrationTarget('registration-consent'))
      return
    }
    try {
      await registerMut.mutateAsync({
        email,
        username,
        password,
        accepted_agreement_version: consent.version,
        captcha_token: captchaRequired ? captcha?.token : undefined,
        captcha_answer: captchaRequired ? captchaAnswer.trim() : undefined,
        email_code: emailCodeRequired ? emailCode.trim() : undefined,
        invite_code: inviteRequired ? inviteCode.trim() : undefined,
      })
      // 注册端点对成功与冲突返回同一响应（防枚举），且注册响应不建立会话：
      // 有邮件投递 → 去验证页；否则 → 去登录页用刚设置的密码登录。
      if (emailCodeRequired) {
        toast.success('注册成功，邮箱已验证，请使用刚设置的密码登录')
        void navigate({ to: '/login', search: redirectSearch })
      } else if (emailDelivery) {
        toast.success('注册成功，请查收邮件完成验证')
        void navigate({ to: '/verify-email', search: { email, ...(redirect ? { redirect } : {}) } })
      } else {
        toast.success('注册请求已受理，请使用刚设置的密码登录')
        void navigate({ to: '/login', search: redirectSearch })
      }
    } catch (err) {
      if (consent.handleVersionError(err)) return
      const msg =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail ?? '注册失败'
          : '注册失败'
      toast.error(msg)
    }
  }

  return (
    <AccountPage title="开一个账号" note={<>
          {inviteRequired
            ? '注册仅限邀请：先填写邮箱验证码，再填写读者群里的邀请码。'
            : '有了账号，就可以留下句子、发布作品，也能在别处读到更多。'}
          {rulesReady && !emailDelivery && (
            <span className="mt-2 block text-xs text-muted-foreground">
              当前站点未开通邮件服务：注册后可直接用邮箱和密码登录，邮箱验证与找回密码暂不可用，
              忘记密码请联系站务邮箱 info@rubbishasci.cn。
            </span>
          )}
        </>}>
          <div>
          <form onSubmit={onSubmit} className="space-y-4" aria-busy={!rulesReady && !capabilities.isError} noValidate>
            {!rulesReady && (
              capabilities.isError ? (
                <p role="alert" className="text-sm text-destructive">
                  注册要求加载失败，已填写的内容会保留。
                  <button type="button" className="ml-1 underline" onClick={() => void capabilities.refetch()}>重新加载</button>
                </p>
              ) : <p role="status" className="text-sm text-muted-foreground">正在确认注册要求，可以先填写基本信息。</p>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">邮箱</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => changeEmail(e.target.value)}
                autoComplete="email"
                aria-invalid={attempted && !emailValid}
                required
              />
              {attempted && emailHint ? (
                <p className="text-xs text-destructive">{emailHint}</p>
              ) : null}
            </div>
            {emailCodeRequired && (
              <div className="space-y-2">
                <Label htmlFor="email-code">邮箱验证码</Label>
                <div className="flex gap-2">
                  <Input
                    id="email-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6 位数字"
                    aria-invalid={attempted && !emailCodeValid}
                    required
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => void sendEmailCode()}
                    disabled={!emailValid || codeSending || codeCooldown > 0}
                  >
                    {codeSending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : codeCooldown > 0 ? (
                      `${codeCooldown}s`
                    ) : codeSent ? (
                      '重发'
                    ) : (
                      '发送验证码'
                    )}
                  </Button>
                </div>
                {attempted && emailCodeHint ? (
                  <p className="text-xs text-destructive">{emailCodeHint}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    验证码 6 位数字，通常 1–2 分钟内到；没看到先翻一下垃圾邮件箱。
                  </p>
                )}
              </div>
            )}
            {inviteRequired && (
              <div className="space-y-2">
                <Label htmlFor="invite-code">邀请码</Label>
                <Input
                  id="invite-code"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="例如 RUBBISH-READER-XXXX-XXXX"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={attempted && !inviteValid}
                  required
                />
                {attempted && inviteHint ? (
                  <p className="text-xs text-destructive">{inviteHint}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    邀请码在读者群公告里；进群才能看到。
                  </p>
                )}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="username">用户名</Label>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                minLength={3}
                aria-invalid={attempted && !usernameValid}
                required
              />
              {attempted && usernameHint ? (
                <p className="text-xs text-destructive">{usernameHint}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">密码</Label>
              <PasswordInput
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                aria-invalid={attempted && !passwordValid}
                required
              />
              {attempted && passwordHint ? (
                <p className="text-xs text-destructive">{passwordHint}</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  至少 8 位。口令长一点比堆符号更有用，别用生日或键盘顺序。
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm">确认密码</Label>
              <PasswordInput
                id="confirm"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                aria-invalid={attempted && !confirmValid}
                required
              />
              {attempted && confirmHint ? (
                <p className="text-xs text-destructive">{confirmHint}</p>
              ) : null}
            </div>
            {captchaRequired && (
              <div className="space-y-2">
                <Label htmlFor="captcha">
                  验证码：{captcha?.question ?? (captchaError ? '暂时不可用' : '加载中…')}
                </Label>
                <Input
                  id="captcha"
                  inputMode="numeric"
                  autoComplete="off"
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value)}
                  placeholder="填计算结果，防批量注册"
                  aria-invalid={attempted && !captchaValid}
                />
                {captchaError ? (
                  <p className="text-xs text-destructive">
                    验证码没加载出来。
                    <button
                      type="button"
                      className="ml-1 underline underline-offset-2 hover:text-foreground"
                      onClick={() => setCaptchaAttempt((n) => n + 1)}
                    >
                      重试
                    </button>
                  </p>
                ) : null}
                {attempted && captchaHint ? (
                  <p className="text-xs text-destructive">{captchaHint}</p>
                ) : null}
                <p className="text-xs text-muted-foreground">一道自建的算术题：不接第三方验证，也不产生费用。</p>
              </div>
            )}
            <RegistrationConsent
              version={consent.version}
              updated={consent.updated}
              invalid={attempted && !consent.version}
              onChange={consent.setVersion}
            />
            <Button
              type="submit"
              className="w-full"
              disabled={!rulesReady || registerMut.isPending}
              aria-busy={registerMut.isPending}
            >
              {registerMut.isPending ? '注册中…' : '注册'}
            </Button>
          </form>
          <p className="mt-3 text-center text-sm text-muted-foreground">
            已有账号？{' '}
            <Link to="/login" search={redirectSearch} className="text-primary hover:underline">
              登录
            </Link>
          </p>
        </div>
    </AccountPage>
  )
}
