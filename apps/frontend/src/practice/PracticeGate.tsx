import { useEffect } from 'react'
import { useAppStore } from './store/useAppStore'
import { PracticeShell } from './PracticeShell'
import './styles/practice.css'
import './practice-embed.css'

/** 进入 Rubbish 刷题前等本机 IndexedDB 就绪，避免先闪一帧空题库。 */
export function PracticeGate() {
  const hydrate = useAppStore((state) => state.hydrate)
  const hydration = useAppStore((state) => state.hydration)
  const hydrationError = useAppStore((state) => state.hydrationError)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  if (hydration === 'ready') return <PracticeShell />

  return (
    <div className="tx-root practice-boot" role="status" aria-live="polite">
      {hydration === 'error' ? (
        <>
          <h1 className="serif">无法打开本地题库</h1>
          <p>{hydrationError || '当前浏览器禁用了本地数据库。'}</p>
          <p>你的数据仍保留在本机。可以重试；也可以在设置页用备份文件恢复。</p>
          <button className="button" onClick={() => void hydrate()}>
            重试
          </button>
        </>
      ) : (
        <>
          <h1 className="serif">Rubbish 刷题</h1>
          <p>正在加载本地题库…</p>
        </>
      )}
    </div>
  )
}
