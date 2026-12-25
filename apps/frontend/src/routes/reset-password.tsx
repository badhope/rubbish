import { useEffect, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { useResetPassword } from '@/hooks/api/use-auth'
import { Button } from '@/components/ui/button'
import { AccountPage } from '@/components/layout/account-page'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { extractError } from '@/lib/utils'
import { authRedirectSearch, normalizeAuthRedirect } from '@/lib/auth-redirect'
import { stripSearchParamFromLocation } from '@/lib/url'
import { PasswordInput } from '@/components/common/password-input'

export const Route = createFileRoute('/reset-password')({
  validateSearch: (search: Record<string, unknown>): { token?: string; redirect?: string } => {
    const token =
      typeof search.token === 'string'
        ? search.token
        : typeof search.token === 'number'
          ? String(search.token)
          : undefined
    const redirect = normalizeAuthRedirect(search.redirect)
    return {
      ...(token ? { token } : {}),
      ...(redirect ? { redirect } : {}),
    }
  },
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const redirect = normalizeAuthRedirect(search.redirect)
  const redirectSearch = authRedirectSearch(redirect)
  const mut = useResetPassword()
  const [token, setToken] = useState(search.token ?? '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [attempted, setAttempted] = useState(false)

  const tokenValid = token.trim().length > 0
  const passwordValid = password.length >= 8
  const confirmValid = confirm.length >= 8
  const passwordsMatch = password === confirm
  const formValid = tokenValid && passwordValid && confirmValid && passwordsMatch

  const passwordHint = passwordValid ? '' : '密码至少 8 位'
  const confirmHint = !confirmValid
    ? '请再次输入密码'
    : passwordsMatch
      ? ''
      : '两次输入的密码不一致'

  // Strip the token query param from the URL as soon as it is read, so it
  // does not linger in browser history or get captured in screenshots.
  useEffect(() => {
    if (search.token) stripSearchParamFromLocation('token')
  }, [search.token])

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAttempted(true)
    if (!formValid) return
    try {
      await mut.mutateAsync({ token, new_password: password })
      toast.success('密码已重置，请使用新密码登录')
      void navigate({ to: '/login', search: redirectSearch })
    } catch (err) {
      toast.error(extractError(err, '重置失败'))
    }
  }

  return (
    <AccountPage title="重置密码" note={<>输入邮件中的令牌和新密码。</>}>
          <div>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="token">重置令牌</Label>
              <Input
                id="token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                aria-invalid={attempted && !tokenValid}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">新密码</Label>
              <PasswordInput
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                autoComplete="new-password"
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
                minLength={8}
                autoComplete="new-password"
                aria-invalid={attempted && !confirmValid}
                required
              />
              {attempted && confirmHint ? (
                <p className="text-xs text-destructive">{confirmHint}</p>
              ) : null}
            </div>
            <Button
              type="submit"
              className="w-full"
              disabled={mut.isPending || !formValid}
            >
              {mut.isPending ? '重置中…' : '重置密码'}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            <Link to="/login" search={redirectSearch} className="text-primary hover:underline">
              返回登录
            </Link>
          </p>
        </div>
    </AccountPage>
  )
}
