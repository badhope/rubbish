import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { AxiosError } from 'axios'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * 把外部传入的跳转地址收敛成"仅站内相对路径"。
 *
 * 背景：`?redirect=` 完全由 URL 控制，直接喂给 router 会造成开放重定向——
 * 攻击者推送 `/login?redirect=https://evil.example/phish`，受害者输入真实
 * 凭据后"登录成功"被静默送到钓鱼站，可信度极高。
 *
 * 规则：必须以单个 `/` 开头且第二个字符不是 `/` 或 `\`（否则 `//evil.com`
 * 会被浏览器当作协议相对 URL、`/\evil.com` 在部分浏览器同样外跳）。
 * 其余一律回退到 fallback。
 */
export function safeInternalPath(
  redirect: string | null | undefined,
  fallback = '/me',
): string {
  if (!redirect) return fallback
  if (!redirect.startsWith('/')) return fallback
  if (redirect.length > 1 && (redirect[1] === '/' || redirect[1] === '\\')) {
    return fallback
  }
  return redirect
}

/**
 * 后端返回的时间是原始 ISO 字符串（如 `2026-09-14T14:21:51.181237Z`），
 * 直接渲染既难读又会撑破卡片布局，统一格式化后再展示。
 * 空值 / 非法值回退到 fallback，避免页面出现 "Invalid Date"。
 */
export function formatDateTime(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback
  // SQLite 会把 timestamptz 读成不带时区的 ISO 字符串；浏览器默认按本地
  // 时间解析，导致演示/单机部署的评论、认领等时间整体偏 8 小时。后端存的
  // 是 UTC，缺时区时补 Z 再交给浏览器换算。
  const hasTimezone = /Z$|[+-]\d{2}:\d{2}$/.test(iso)
  const date = new Date(hasTimezone ? iso : `${iso}Z`)
  if (Number.isNaN(date.getTime())) return fallback
  // 秒级精度对站内时间没有意义，还会在不同浏览器语言下撑出两种格式。
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// 后端 detail 目前是英文（FastAPI/OAuth2 惯例），界面上直接抛出会让中文用户
// 看到 "Invalid credentials" 这类原文。此处集中映射常见认证/权限/校验错误，
// 未命中的 detail 原样返回（新增后端错误时可在下表补充）。
const BACKEND_ERROR_ZH: Record<string, string> = {
  'Too many requests. Please slow down.': '操作太频繁，触发了限流；稍等片刻再试。',
  'Invalid credentials': '用户名或密码不正确',
  'User account is disabled': '账号已被停用，请联系社区管理员',
  'Invalid or expired two-factor session; log in again': '验证会话已过期，请重新登录',
  'Invalid or expired refresh token': '登录状态已过期，请重新登录',
  'Invalid refresh token': '登录状态已过期，请重新登录',
  'Not authenticated': '请先登录',
  'Insufficient permissions': '没有权限执行此操作',
  'Resource not found': '内容不存在或已被删除',
  'Submission not found': '记录不存在或已被删除',
  'This resource has no downloadable file': '该内容没有可下载的文件',
  'This resource has no online manuscript': '该内容没有在线全文',
  'Only the submitter can upload files': '只有记录作者本人可以上传文件',
  'File exceeds maximum size': '文件超过大小限制',
  'Unsupported file type': '不支持该文件类型',
  'Comment not found': '评论不存在',
  'Reading list not found': '阅读列表不存在',
  'Assignment not found': '任务不存在',
  'Email already registered': '该邮箱已注册',
  'Username already taken': '该用户名已被占用',
  'Slug already taken in this tenant': '该短链接已被占用',
  'DOI already exists in this catalog': '这个编号已经有人用了',
}

export function translateBackendError(detail: string): string {
  return BACKEND_ERROR_ZH[detail] ?? detail
}

// Single source of truth for converting a thrown value (axios + unknown)
// into a user-facing toast message. Used by every mutation catch block.
const VALIDATION_FIELD_LABELS: Record<string, string> = {
  title: '标题',
  type: '类型',
  body_markdown: '正文',
  authors: '作者署名',
  author_affiliations: '作者单位',
  year: '年份',
  venue: '发表载体',
  discipline: '主话题',
  subdiscipline: '子方向',
  abstract: '摘要',
  preview: '简介',
  keywords: '关键词',
  tags: '标签',
  doi: 'DOI',
  external_url: '原文链接',
  download_url: '下载链接',
  corresponding_author_email: '通讯作者邮箱',
  publish_at: '预约公开时间',
}

function validationFieldLabel(parts: unknown[]): string {
  return parts
    .filter((part) => part !== 'body' && part !== 'query' && part !== 'path')
    .map((part) =>
      typeof part === 'number' || /^\d+$/.test(String(part))
        ? `第 ${Number(part) + 1} 项`
        : (VALIDATION_FIELD_LABELS[String(part)] ?? String(part)),
    )
    .join(' · ')
}

function validationMessage(message: string, type?: string): string {
  if (type === 'missing' || message === 'Field required' || message === 'Missing required field') {
    return '缺少必填项'
  }
  if (type === 'url_parsing' || type === 'url_scheme' || message.includes('valid URL')) {
    return '需填写完整链接（以 http:// 或 https:// 开头）'
  }
  if (type === 'string_too_long' || type === 'too_long') return '内容超过最大长度'
  if (type === 'literal_error') return '取值不在允许范围'
  if (message.startsWith('Value error, ')) return message.slice('Value error, '.length)
  if (message.startsWith('Input should be')) return `格式不正确（${message}）`
  return message || '格式不正确'
}

function formatValidationErrors(
  items: Array<{ parts: unknown[]; message: string; type?: string }>,
): string | null {
  const parts = items.slice(0, 3).map((item) => {
    const field = validationFieldLabel(item.parts)
    const message = validationMessage(item.message, item.type)
    return field ? `${field}：${message}` : message
  })
  return parts.length ? `提交内容有误：${parts.join('；')}` : null
}

export function extractError(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    const data = err.response?.data as { detail?: unknown; errors?: unknown } | undefined
    const detail = data?.detail
    // 站点自定义的 422 problem+json：detail 固定为 "Validation error"，
    // 真正的字段错误在同级 errors 数组里。
    if (Array.isArray(data?.errors)) {
      const message = formatValidationErrors(
        data.errors
          .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
          .map((item) => ({
            parts: String(item.field ?? '')
              .split('.')
              .filter(Boolean),
            message: typeof item.message === 'string' ? item.message : '格式不正确',
            type: typeof item.type === 'string' ? item.type : undefined,
          })),
      )
      if (message) return message
    }
    if (typeof detail === 'string') return translateBackendError(detail)
    // 兼容标准 FastAPI 422：detail 本身就是数组。
    if (Array.isArray(detail)) {
      const message = formatValidationErrors(
        detail
          .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
          .map((item) => ({
            parts: Array.isArray(item.loc) ? item.loc : [],
            message: typeof item.msg === 'string' ? item.msg : '格式不正确',
            type: typeof item.type === 'string' ? item.type : undefined,
          })),
      )
      if (message) return message
    }
    // 等级门禁等结构化错误：{ code, required_level, current_level, message }
    // 直接把 message 抛给用户；没有 message 时退回固定文案。
    if (detail && typeof detail === 'object') {
      const message = (detail as { message?: unknown }).message
      if (typeof message === 'string' && message) return message
    }
  }
  return fallback
}

// Parse a comma-separated list field (authors / tags / keywords / jel_codes)
// into a trimmed, empty-filtered string array. Replaces the repeated inline
// `.split(',').map(s => s.trim()).filter(Boolean)` pattern across the app.
// Authors paste from Word/WPS, so ASCII and full-width separators (Chinese
// comma, semicolon, enumeration comma) all count. Duplicates are dropped so
// the same term cannot become both a tag and a duplicate facet.
export function parseListField(s: string): string[] {
  const unique = new Set<string>()
  return s
    .split(/[,，;；、]/)
    .map((x) => x.trim())
    .filter((x) => {
      if (!x) return false
      const key = x.toLocaleLowerCase()
      if (unique.has(key)) return false
      unique.add(key)
      return true
    })
}

// 作者名展示统一入口：
// 1) 把 "Last, First" 规范成 "First Last"（BibTeX/RIS 导入常带逗号格式，
//    直接 join 会让人误以为拆成多个作者）；
// 2) 超过 2 位作者时截断为 "前两位 et al."。
//
// P0 兜底：数据侧会清掉姓名含 bigbad 的脏数据，但缓存/旧接口可能还带出来，
// 展示层统一过滤，防止脏作者名漏到读者视野。
export function sanitizeAuthors(authors: string[] | null | undefined): string[] {
  if (!authors) return []
  return authors.filter((a) => {
    if (!a) return false
    // 大小写不敏感匹配 "bigbad"，避免 BigBad / BIGBAD 变体漏网
    return !a.toLowerCase().includes('bigbad')
  })
}

export function formatAuthors(authors: string[], limit = 2): string {
  const names = sanitizeAuthors(authors).map((a) => {
    const parts = a
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    return parts.length >= 2 ? `${parts.slice(1).join(' ')} ${parts[0]}` : a
  })
  if (names.length > limit) {
    return `${names.slice(0, limit).join('、')} 等`
  }
  return names.join('、')
}

// Trigger a browser download from a Blob response (export / file download).
// Filename is parsed from Content-Disposition, falling back to fallbackName.
// Deduplicates the blob-download logic previously hand-rolled in
// exportResources() and downloadSubmissionFile().
export function downloadBlob(data: Blob, disposition: string, fallbackName: string): void {
  // RFC 5987 takes precedence: filename*=UTF-8''... carries Chinese titles.
  // Without this, the ASCII fallback (`filename="..."`) wins and the user
  // receives a file named with underscores instead of the article title.
  const encoded = /filename\*=UTF-8''([^;\n]+)/i.exec(disposition)
  let filename: string
  if (encoded?.[1]) {
    try {
      filename = decodeURIComponent(encoded[1].trim())
    } catch {
      filename = fallbackName
    }
  } else {
    const match = /filename="?([^";]+)"?/.exec(disposition)
    filename = match?.[1] ?? fallbackName
  }
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  // 立刻 revoke 会让下载在开始前就被取消，延迟释放即可。
  // 不再给移动端加 target=_blank：浏览器里点“下载”应当保存文件，
  // 新标签会把 blob 当页面打开，反而落不了盘。
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000)
}

// Backend list endpoints return a bare array with no meta; the total page
// count is inferred from whether the current page came back full. Extracted
// from the identical logic in admin/users.tsx and admin/audit-logs.tsx.
export function inferTotalPagesFromFullPage(
  items: unknown[],
  pageSize: number,
  page: number,
): number {
  return items.length >= pageSize ? page + 1 : page
}
