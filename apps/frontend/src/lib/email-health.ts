export type EmailAccountHealth = {
  from_address: string
  host: string
  port: number
  probe_ok?: boolean | null
}

export type EmailHealthInput = {
  configured: boolean
  reachable: boolean
  detail: string
  accounts?: EmailAccountHealth[]
}

export type EmailHealthSummary = {
  problem: boolean
  status: 'ok' | 'warn' | 'fail'
  detail: string
  note: string | null
  failedAddresses: string[]
  primaryOk: boolean | null
}

/**
 * 把邮件自检明细与逐账号探测结果合并成一句准确的话。
 *
 * 旧逻辑只要 detail 里出现「失败」就写成「主账号认证失败，备用发件账号可用」，
 * 但当真正失败的是 126 备用账号时会把正常的主企业邮箱也报成故障；
 * 反过来全部账号都失败时又会谎称还有备用可用。
 */
export function summarizeEmailHealth(email: EmailHealthInput): EmailHealthSummary {
  if (!email.configured) {
    return {
      problem: true,
      status: 'warn',
      detail: '邮件通道未配置，仅站内通知',
      note: null,
      failedAddresses: [],
      primaryOk: null,
    }
  }

  const accounts = email.accounts ?? []
  const primary = accounts[0]
  const primaryOk = typeof primary?.probe_ok === 'boolean' ? primary.probe_ok : null
  const probedAccounts = accounts.filter((a) => typeof a.probe_ok === 'boolean')
  const failedAddresses = probedAccounts
    .filter((a) => a.probe_ok === false)
    .map((a) => a.from_address)
  const backups = accounts.slice(1)
  const availableBackups = backups.filter((a) => a.probe_ok === true)
  const hasUnknownProbeFailure =
    probedAccounts.length === 0 && Boolean(email.detail && email.detail.includes('失败'))

  if (!email.reachable) {
    return {
      problem: true,
      status: 'fail',
      detail: '邮件通道探测失败，请检查 SMTP 配置',
      note: '当前无法发信，通知邮件会发送失败。',
      failedAddresses,
      primaryOk,
    }
  }

  if (primaryOk === false) {
    const hasBackup = availableBackups.length > 0
    const backupNames = availableBackups.map((a) => a.from_address).join('、')
    return {
      problem: true,
      status: 'warn',
      detail: hasBackup
        ? `主发件账号认证失败，仍有 ${availableBackups.length} 个备用账号可用（${backupNames}）`
        : '主发件账号认证失败，且没有可用备用账号',
      note: hasBackup
        ? '主账号认证失败，当前仍可通过备用账号发信；建议尽快修复主账号。'
        : '主账号认证失败且没有可用备用账号，通知邮件会发送失败。',
      failedAddresses,
      primaryOk,
    }
  }

  if (failedAddresses.length > 0 || hasUnknownProbeFailure) {
    const names = failedAddresses.join('、')
    return {
      problem: true,
      status: 'warn',
      detail: names
        ? `主账号正常；备用发件账号认证失败（${names}）`
        : '主账号正常；部分发件账号认证失败，请展开查看明细',
      note: names
        ? `主账号正常，备用账号 ${names} 认证失败，不影响当前发信，但主账号异常时会少一层兜底。`
        : '主账号正常，但部分发件账号认证失败，请检查发件池配置。',
      failedAddresses,
      primaryOk,
    }
  }

  return {
    problem: false,
    status: 'ok',
    detail: '',
    note: null,
    failedAddresses: [],
    primaryOk,
  }
}