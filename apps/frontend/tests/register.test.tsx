import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import { toast } from 'sonner'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { Route } from '@/routes/register'

// Exercise the split route itself without forcing the registration form and
// agreement renderer into every page's initial bundle for a test-only export.
const RegisterPage = Route.options.component!
beforeAll(async () => { await RegisterPage.preload?.() })

const { navigate, success, info, capabilities } = vi.hoisted(() => ({
 navigate: vi.fn(),
 success: vi.fn(),
 info: vi.fn(),
 capabilities: { emailDelivery: false, emailCode: false, pending: false, failed: false, refetch: vi.fn() },
}))

vi.mock('@tanstack/react-router', async (importOriginal) => ({
 ...(await importOriginal<typeof import('@tanstack/react-router')>()),
 createFileRoute: () => (options: unknown) => ({ options, useSearch: () => ({}) }),
 Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
 useNavigate: () => navigate,
}))
vi.mock('sonner', () => ({ toast: { success, info, error: vi.fn() } }))
vi.mock('@/hooks/use-capabilities', () => ({
 useCapabilities: () => ({
  data: capabilities.pending || capabilities.failed ? undefined : {
   email_delivery: capabilities.emailDelivery, registration_email_code_required: capabilities.emailCode,
  },
  isError: capabilities.failed,
  refetch: capabilities.refetch,
 }),
}))

function mockAgreementAndCaptcha() {
  vi.spyOn(api, 'get').mockImplementation(async (path) => ({ data: path.includes('/privacy/') ? { version: 'test-edition', markdown: '## 一、隐私政策（Privacy Policy）\n\n## 二、用户服务协议（Terms of Service）' } : { token: 'cap', question: '1 + 1 =' } }))
}

describe('registration response', () => {
 beforeEach(() => {
  sessionStorage.removeItem('rubbish-register-draft')
  vi.restoreAllMocks()
  navigate.mockReset()
  success.mockReset()
  info.mockReset()
  capabilities.emailCode = false
  capabilities.emailDelivery = false
  capabilities.pending = capabilities.failed = false
  capabilities.refetch.mockClear()
  useAuthStore.setState({ token: null, user: null })
 })

 it('waits for the actual registration rules and preserves the form on retry', async () => {
  capabilities.pending = true
  mockAgreementAndCaptcha()
  const client = new QueryClient()
  const form = () => <QueryClientProvider client={client}><RegisterPage /></QueryClientProvider>
  const { rerender } = render(form())
  const user = userEvent.setup()
  expect(screen.queryByLabelText(/验证码/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '注册' })).toBeDisabled()
  await user.type(screen.getByLabelText('邮箱'), 'one@example.test')
  capabilities.pending = false
  capabilities.failed = true
  rerender(form())
  expect(screen.getByRole('button', { name: '注册' })).toBeDisabled()
  expect(screen.queryByText(/未开通邮件服务/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '重新加载' }))
  expect(capabilities.refetch).toHaveBeenCalledOnce()
  capabilities.failed = false
  capabilities.emailCode = true
  capabilities.emailDelivery = true
  rerender(form())
  expect(screen.getByLabelText('邮箱')).toHaveValue('one@example.test')
  expect(screen.getByLabelText('邮箱验证码')).toBeVisible()
  expect(screen.getByRole('button', { name: '注册' })).toBeEnabled()
  expect(api.get).not.toHaveBeenCalledWith('/auth/captcha')
 })

 it.each(['null', '{"email":42}', '{"email":"ok@example.test","codeSentAt":9999999999999}'])('ignores damaged or future cooldowns in %s', (raw) => {
  capabilities.emailCode = true
  mockAgreementAndCaptcha()
  sessionStorage.setItem('rubbish-register-draft', raw)
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  expect(screen.getByRole('button', { name: '发送验证码' })).toBeVisible()
 })

 it('restores the original recipient cooldown and clears old digits on address changes', async () => {
  capabilities.emailCode = true
  mockAgreementAndCaptcha()
  sessionStorage.setItem('rubbish-register-draft', JSON.stringify({ email: 'one@example.test', codeSentAt: Date.now() }))
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  const user = userEvent.setup()
  const address = screen.getByLabelText('邮箱', { exact: true })
  const digits = screen.getByLabelText('邮箱验证码')
  expect(await screen.findByRole('button', { name: /^\d+s$/ })).toBeDisabled()
  await user.type(digits, '123456')
  await user.clear(address)
  await user.type(address, 'two@example.test')
  expect(digits).toHaveValue('')
  expect(screen.getByRole('button', { name: '发送验证码' })).toBeEnabled()
  expect(JSON.parse(sessionStorage.getItem('rubbish-register-draft')!)).toEqual({ email: 'two@example.test' })
  await user.clear(address)
  await user.type(address, 'ONE@example.test')
  expect(screen.getByRole('button', { name: /^\d+s$/ })).toBeDisabled()
 })

 it('ignores confirmation of the previous address after switching', async () => {
  capabilities.emailCode = true
  mockAgreementAndCaptcha()
  let finish!: () => void
  vi.spyOn(api, 'post').mockImplementation(() => new Promise((resolve) => { finish = () => resolve({ data: {} }) }))
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  const user = userEvent.setup()
  const address = screen.getByLabelText('邮箱', { exact: true })
  await user.type(address, 'one@example.test')
  await user.click(screen.getByRole('button', { name: '发送验证码' }))
  await user.clear(address)
  await user.type(address, 'two@example.test')
  finish()
  await waitFor(() => expect(screen.getByRole('button', { name: '发送验证码' })).toBeEnabled())
  expect(JSON.parse(sessionStorage.getItem('rubbish-register-draft')!)).toEqual({ email: 'two@example.test' })
 })

 it('does not authenticate or claim automatic login for a message response', async () => {
  mockAgreementAndCaptcha()
  vi.spyOn(api, 'post').mockResolvedValue({ data: { message: 'generic response' } })
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('邮箱'), 'test@example.com')
  await user.type(screen.getByLabelText('用户名'), 'testuser')
  await user.type(screen.getByLabelText('密码', { exact: true }), 'password123')
  await user.type(screen.getByLabelText('确认密码'), 'password123')
  await user.type(screen.getByLabelText(/验证码/), '2')
  await user.click(screen.getByRole('button', { name: '阅读并同意两份协议（必填）' }))
  await user.click(await screen.findByRole('button', { name: '我已阅读并同意以上两份协议' }))
  await user.click(screen.getByRole('button', { name: '注册' }))
  await waitFor(() => expect(success).toHaveBeenCalled())
  expect(api.post).toHaveBeenCalledWith('/auth/register', expect.objectContaining({ accepted_agreement_version: 'test-edition' }))
  expect(success).not.toHaveBeenCalledWith('注册成功，已自动登录')
  expect(navigate).not.toHaveBeenCalledWith({ to: '/dashboard' })
  expect(navigate).toHaveBeenCalledWith({ to: '/login' })
  expect(useAuthStore.getState().token).toBeNull()
  expect(useAuthStore.getState().user).toBeNull()
 })

 it('requires a positive decision, retains the form on dismissal and supports withdrawing it', async () => {
  mockAgreementAndCaptcha()
  const post = vi.spyOn(api, 'post')
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('邮箱'), 'reader@example.com')
  await user.type(screen.getByLabelText('用户名'), 'reader')
  await user.type(screen.getByLabelText('密码', { exact: true }), 'password123')
  await user.type(screen.getByLabelText('确认密码'), 'password123')
  await user.type(screen.getByLabelText(/验证码/), '2')
  const submit = screen.getByRole('button', { name: '注册' })
  const read = screen.getByRole('button', { name: '阅读并同意两份协议（必填）' })
  expect(submit).toBeEnabled()
  await user.click(submit)
  expect(await screen.findByText(/还没同意两份协议/)).toBeVisible()
  expect(post).not.toHaveBeenCalled()
  expect(toast.error).not.toHaveBeenCalled()
  expect(info).toHaveBeenCalledWith('请先阅读两份协议，并在文末点「我已阅读并同意」')
  await user.click(read)
  expect(await screen.findByRole('heading', { name: /Terms of Service/ })).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.getByLabelText('用户名')).toHaveValue('reader')
  expect(post).not.toHaveBeenCalled()
  await user.click(read)
  await user.click(await screen.findByRole('button', { name: '我已阅读并同意以上两份协议' }))
  expect(screen.queryByText(/还没同意两份协议/)).toBeNull()
  await user.click(screen.getByRole('button', { name: '撤销同意' }))
  await user.click(submit)
  expect(await screen.findByText(/还没同意两份协议/)).toBeVisible()
  expect(post).not.toHaveBeenCalled()
 })

 it('keeps acceptance unavailable when the documents cannot load, and lets the reader retry', async () => {
  let loaded = false
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
   if (!path.includes('/privacy/')) return { data: { token: 'cap', question: '1 + 1 =' } }
   if (!loaded) throw new Error('offline')
   return { data: { version: 'restored', markdown: '## 一、隐私政策\n\n## 二、用户服务协议' } }
  })
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: '阅读并同意两份协议（必填）' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('协议全文加载失败')
  expect(screen.queryByRole('button', { name: '我已阅读并同意以上两份协议' })).toBeNull()
  loaded = true
  await user.click(screen.getByRole('button', { name: '重新加载协议' }))
  await user.click(await screen.findByRole('button', { name: '我已阅读并同意以上两份协议' }))
  expect(screen.getByText('已同意隐私政策和用户服务协议。')).toBeInTheDocument()
 })

 it('asks for fresh consent inline if the displayed edition expires during signup', async () => {
  let version = 'first-edition'
  vi.spyOn(api, 'get').mockImplementation(async path => ({
   data: path.includes('/privacy/') ? { version, markdown: '## 一、隐私政策\n\n## 二、用户服务协议' } : { token: 'cap', question: '1 + 1 =' },
  }))
  const expired = Object.assign(new AxiosError('Outdated agreement'), { response: { status: 428 } })
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(expired).mockResolvedValue({ data: { message: 'ok' } })
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('邮箱'), 'reader@example.com')
  await user.type(screen.getByLabelText('用户名'), 'reader')
  await user.type(screen.getByLabelText('密码', { exact: true }), 'password123')
  await user.type(screen.getByLabelText('确认密码'), 'password123')
  await user.type(screen.getByLabelText(/验证码/), '2')
  const submit = screen.getByRole('button', { name: '注册' })
  async function accept() {
   await user.click(screen.getByRole('button', { name: '阅读并同意两份协议（必填）' }))
   await user.click(await screen.findByRole('button', { name: '我已阅读并同意以上两份协议' }))
  }
  await accept()
  version = 'second-edition'
  await user.click(submit)
  expect(await screen.findByText('协议已更新，请重新阅读并确认两份协议。')).toBeVisible()
  expect(submit).toBeEnabled()
  expect(toast.error).not.toHaveBeenCalled()
  expect(screen.getByLabelText('用户名')).toHaveValue('reader')
  await accept()
  await user.click(submit)
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/auth/register', expect.objectContaining({ accepted_agreement_version: version })))
 })

 it('sends the user to email verification when delivery is configured', async () => {
  capabilities.emailDelivery = true
  mockAgreementAndCaptcha()
  vi.spyOn(api, 'post').mockResolvedValue({ data: { message: 'generic response' } })
  render(<QueryClientProvider client={new QueryClient()}><RegisterPage /></QueryClientProvider>)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('邮箱'), 'test@example.com')
  await user.type(screen.getByLabelText('用户名'), 'testuser')
  await user.type(screen.getByLabelText('密码', { exact: true }), 'password123')
  await user.type(screen.getByLabelText('确认密码'), 'password123')
  await user.type(screen.getByLabelText(/验证码/), '2')
  await user.click(screen.getByRole('button', { name: '阅读并同意两份协议（必填）' }))
  await user.click(await screen.findByRole('button', { name: '我已阅读并同意以上两份协议' }))
  await user.click(screen.getByRole('button', { name: '注册' }))
  await waitFor(() =>
   expect(navigate).toHaveBeenCalledWith({
    to: '/verify-email',
    search: { email: 'test@example.com' },
   }),
  )
  expect(useAuthStore.getState().token).toBeNull()
 })

})
