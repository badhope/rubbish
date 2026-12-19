export type DownloadChannel = 'browser' | 'native-share'

export type DownloadResult =
  | { ok: true; channel: DownloadChannel }
  | { ok: false; error: string }

/**
 * 所有导出（CSV、题库包、完整备份、加密包）的唯一入口。
 *
 * 返回结果而不是抛异常：调用方可以在设置页或分享面板里给用户一句明确反馈，
 * 不会出现「点了导出但什么都没发生」。
 */
/** 去掉路径分隔符与在 Windows / Android 上非法的字符。 */
function safeFileName(name: string): string {
  const cleaned = Array.from(name)
    .map((ch) => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
  return cleaned || 'download'
}

export async function downloadBlob(fileName: string, blob: Blob): Promise<DownloadResult> {
  try {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = safeFileName(fileName)
    anchor.rel = 'noopener'
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    return { ok: true, channel: 'browser' }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export async function downloadText(
  fileName: string,
  text: string,
  type: string,
): Promise<DownloadResult> {
  return downloadBlob(fileName, new Blob([text], { type }))
}
