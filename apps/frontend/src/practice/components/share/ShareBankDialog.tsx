import { useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import type { ImportedBank } from '../../store/useAppStore'
import { encryptBankPackage, generateSharePassword } from '../../lib/securePackage'
import { downloadBlob } from '../../lib/download'
import { Check, Copy, Download, Share2, X } from '../ui/icons'

type EncryptedBankPayload = Awaited<ReturnType<typeof encryptBankPackage>>

/** 旧版 WebView / 未授予剪贴板权限时的兜底复制。 */
function copyWithTextarea(text: string): void {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '0'
  area.style.left = '-9999px'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.focus()
  area.select()
  area.setSelectionRange(0, text.length)
  const copied = document.execCommand('copy')
  area.remove()
  if (!copied) throw new Error('copy failed')
}

export function ShareBankDialog({
  bank,
  onClose,
}: {
  bank: ImportedBank
  onClose: () => void
}) {
  const [password, setPassword] = useState(() => generateSharePassword())
  const shareKey = `${bank.id}:${password}`
  const [encryptedState, setEncryptedState] = useState<{
    key: string
    payload: EncryptedBankPayload | null
    error: string
    pending: boolean
  }>({ key: '', payload: null, error: '', pending: true })
  const current =
    encryptedState.key === shareKey
      ? encryptedState
      : { key: shareKey, payload: null, error: '', pending: true }
  const payload = current.payload
  const encrypting = current.pending
  const error = current.error
  const [copied, setCopied] = useState(false)
  const [shareError, setShareError] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [downloadNotice, setDownloadNotice] = useState('')

  useEffect(() => {
    let cancelled = false
    encryptBankPackage(bank, password)
      .then((result) => {
        if (cancelled) return
        setEncryptedState({ key: shareKey, payload: result, error: '', pending: false })
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setEncryptedState({
          key: shareKey,
          payload: null,
          error: reason instanceof Error ? reason.message : String(reason),
          pending: false,
        })
      })
    return () => {
      cancelled = true
    }
  }, [bank, password, shareKey])

  const regenerate = () => {
    setPassword(generateSharePassword())
    setCopied(false)
    setShareError('')
  }

  const copyPassword = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(password)
      setCopied(true)
    } catch {
      try {
        copyWithTextarea(password)
        setCopied(true)
      } catch {
        setCopied(false)
        setShareError('复制失败，请长按口令手动复制。')
      }
    }
  }

  const download = async () => {
    if (!payload || downloading) return
    setDownloading(true)
    setDownloadNotice('')
    setShareError('')
    const result = await downloadBlob(
      payload.fileName,
      new Blob([payload.payload], { type: 'application/json;charset=utf-8' }),
    )
    if (result.ok) {
      setDownloadNotice(
        result.channel === 'native-share'
          ? '已生成加密题库包，请在系统面板中选择保存位置或发送方式。'
          : '加密题库包已开始下载。',
      )
    } else {
      setShareError(`导出失败：${result.error}。可重试。`)
    }
    setDownloading(false)
  }

  const close = () => onClose()

  return (
    <Dialog.Root open onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="search-layer" />
        <Dialog.Content className="share-panel" aria-label="分享题库">
          <div className="share-head">
            <div>
              <Dialog.Title className="serif share-title">分享「{bank.title}」</Dialog.Title>
              <p className="share-subtitle">
                生成一个加密题库包。对方导入时需要输入下面的口令，文件和口令请分开传递。
              </p>
            </div>
            <button className="icon-button" onClick={close} aria-label="关闭分享">
              <X />
            </button>
          </div>

          <div className="share-password">
            <div>
              <span className="share-label">一次性分享口令</span>
              <code className="mono">{password}</code>
            </div>
            <div className="share-password-actions">
              <button className="button button-ghost button-sm" onClick={() => void copyPassword()}>
                {copied ? <Check /> : <Copy />} {copied ? '已复制' : '复制'}
              </button>
              <button className="button button-ghost button-sm" onClick={regenerate}>
                换一个
              </button>
            </div>
          </div>

          {encrypting ? (
            <div className="share-state">
              <span className="share-spinner" aria-hidden="true" />
              正在用 AES-256-GCM 加密…
            </div>
          ) : error ? (
            <p className="import-error" role="alert">
              {error}
            </p>
          ) : payload ? (
            <>
              <div className="share-actions">
                <button
                  className="button button-primary"
                  onClick={() => void download()}
                  disabled={downloading}
                >
                  <Download /> {downloading ? '生成中…' : '下载加密题库包'}
                </button>
                <span className="share-platform-note">
                  <Share2 /> 下载后可通过系统分享或聊天工具发给好友；文件不会上传服务器。
                </span>
              </div>

              {downloadNotice ? (
                <p className="share-download-note" role="status">
                  {downloadNotice}
                </p>
              ) : null}

              {shareError ? (
                <p className="import-error" role="alert">
                  {shareError}
                </p>
              ) : null}

              <p className="share-foot">
                文件后缀为 .rubbish-bank.enc.json。加密参数为 PBKDF2-SHA256（310,000 次）与
                AES-256-GCM；口令不写入文件，也不会上传。
              </p>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
