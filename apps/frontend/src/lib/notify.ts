import { toast as sonnerToast } from 'sonner'
import { emitProblem } from '@/lib/problem'

let installed = false
let rawErrorToast: ((message: unknown, data?: unknown) => unknown) | null = null

function messageText(message: unknown): string {
  if (typeof message === 'string') return message
  if (typeof message === 'number') return String(message)
  if (message instanceof Error) return message.message
  return '操作没有完成，请查看页面提示。'
}

/**
 * Sonner is excellent for lightweight confirmations, but a 4-second toast in
 * the corner is not enough to explain a failed submission, a rejected upload,
 * or a rate-limited mail request. Patch only error/warning toasts so every
 * existing call site immediately gains the diagnostic card without a
 * mechanical rewrite of 190 call sites.
 */
export function installProblemToasts(): void {
  if (installed || typeof window === 'undefined') return
  installed = true

  const originalError = sonnerToast.error.bind(sonnerToast)
  rawErrorToast = originalError as (message: unknown, data?: unknown) => unknown
  sonnerToast.error = ((message: unknown, data?: unknown) => {
    emitProblem({
      source: 'toast',
      tone: 'error',
      title: '操作没有完成',
      message: messageText(message),
    })
    return originalError(message as never, data as never)
  }) as typeof sonnerToast.error

  const originalWarning = sonnerToast.warning.bind(sonnerToast)
  sonnerToast.warning = ((message: unknown, data?: unknown) => {
    emitProblem({
      source: 'toast',
      tone: 'warning',
      title: '需要注意',
      message: messageText(message),
    })
    return originalWarning(message as never, data as never)
  }) as typeof sonnerToast.warning
}


/**
 * 表单校验/本地规则提示：样式仍是 error toast，但不进入全站异常诊断卡。
 * 缺标题、字数不够、选错文件类型都属于用户可立即修正的输入问题，
 * 不应该弹出带“复制诊断信息 / 查看服务状态”的系统故障弹窗。
 */
export function validationError(message: unknown, data?: unknown): string | number {
  if (rawErrorToast) return rawErrorToast(message, data) as string | number
  return sonnerToast.error(message as never, data as never)
}
