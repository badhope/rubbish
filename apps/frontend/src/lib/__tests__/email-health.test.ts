import { describe, expect, it } from 'vitest'
import { summarizeEmailHealth, type EmailHealthInput } from '../email-health'

const base: EmailHealthInput = {
  configured: true,
  reachable: true,
  detail: '',
  accounts: [
    { from_address: 'info@rubbishasci.cn', host: 'smtp.exmail.qq.com', port: 465, probe_ok: true },
    { from_address: 'backup@126.com', host: 'smtp.126.com', port: 465, probe_ok: false },
    { from_address: 'backup@foxmail.com', host: 'smtp.qq.com', port: 465, probe_ok: true },
  ],
}

describe('summarizeEmailHealth', () => {
  it('备用账号失败时不再误报主账号认证失败', () => {
    const summary = summarizeEmailHealth(base)
    expect(summary.problem).toBe(true)
    expect(summary.status).toBe('warn')
    expect(summary.detail).toContain('主账号正常')
    expect(summary.detail).toContain('backup@126.com')
    expect(summary.detail).not.toContain('主发件账号认证失败')
    expect(summary.note).toContain('不影响当前发信')
  })

  it('主账号失败但有可用备用账号时说明仍有备用可用', () => {
    const summary = summarizeEmailHealth({
      ...base,
      accounts: [
        { ...base.accounts![0], probe_ok: false },
        base.accounts![1],
        base.accounts![2],
      ],
    })
    expect(summary.status).toBe('warn')
    expect(summary.detail).toContain('主发件账号认证失败')
    expect(summary.detail).toContain('1 个备用账号可用')
    expect(summary.note).toContain('主账号认证失败')
  })

  it('主账号与备用均失败时明确告知无备用可用', () => {
    const summary = summarizeEmailHealth({
      ...base,
      reachable: false,
      accounts: base.accounts!.map((account) => ({ ...account, probe_ok: false })),
    })
    expect(summary.status).toBe('fail')
    expect(summary.note).toContain('无法发信')
  })

  it('全部探测正常时不产生告警', () => {
    const summary = summarizeEmailHealth({
      ...base,
      accounts: base.accounts!.map((account) => ({ ...account, probe_ok: true })),
    })
    expect(summary.problem).toBe(false)
    expect(summary.status).toBe('ok')
    expect(summary.note).toBeNull()
  })

  it('未配置时给出未配置提示', () => {
    const summary = summarizeEmailHealth({ ...base, configured: false, reachable: false })
    expect(summary.problem).toBe(true)
    expect(summary.detail).toContain('未配置')
  })
})