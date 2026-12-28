import { FlaskConical } from 'lucide-react'
import { useLang } from '@/lib/i18n'

/** Says, in place, that what is shown is an example kept in this browser. Remove it with the local store. */
export function SampleNote({ zh, en, onReset }: { zh: string; en: string; onReset?: () => void }) {
  const english = useLang() === 'en'
  return (
    <p className="sample-note" data-i18n-skip>
      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
      <span><b>{english ? 'Prototype' : '原型示例'}</b> {english ? en : zh}</span>
      {onReset && <button type="button" onClick={onReset}>{english ? 'Reset the examples' : '恢复示例'}</button>}
    </p>
  )
}
