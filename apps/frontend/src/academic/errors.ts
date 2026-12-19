export function academicErrorMessage(error: unknown, fallback = '这次操作没有完成，请稍后再试'): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const data = (error as { response?: { data?: { detail?: unknown } } }).response?.data
    const detail = data?.detail
    if (typeof detail === 'string' && detail.trim()) return detail
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: unknown }
      if (typeof first?.msg === 'string') {
        return first.msg.replace(/^Value error,\s*/, '').trim() || fallback
      }
    }
  }
  if (error instanceof Error && error.message.trim()) return error.message
  return fallback
}
