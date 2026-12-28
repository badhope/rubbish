import { useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { useLang } from '@/lib/i18n'

/** Says, in place, that what is shown is an example kept in this browser. Remove it with the local store. */
export function SampleNote({ zh, en, onReset }: { zh: string; en: string; onReset?: () => boolean }) {
  const english = useLang() === 'en'
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <p className="sample-note" data-i18n-skip>
        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
        <span><b>{english ? 'Prototype' : '原型示例'}</b> {english ? en : zh}</span>
        {onReset && <button type="button" onClick={() => setConfirming(true)}>{english ? 'Reset the examples' : '恢复示例'}</button>}
      </p>
      {onReset && <ConfirmDialog
        open={confirming}
        destructive
        onOpenChange={setConfirming}
        title={english ? 'Reset these examples?' : '恢复这组示例？'}
        description={english
          ? 'This permanently removes local changes to these examples for everyone using this browser.'
          : '这会清除当前浏览器中所有人对这组示例的改动，无法撤销。'}
        confirmText={english ? 'Reset' : '确认恢复'}
        cancelText={english ? 'Cancel' : '取消'}
        onConfirm={() => {
          if (!onReset()) toast.error(english ? 'Reset failed. Check browser storage permissions.' : '恢复失败，请检查浏览器存储权限。')
        }}
      />}
    </>
  )
}
