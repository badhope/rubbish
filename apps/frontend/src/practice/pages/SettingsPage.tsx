import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppStore } from '../store/useAppStore'
import { useDataLayer } from '../hooks/useDataLayer'
import { collections } from '../data/taxonomy'
import { getQuestion, isBareContentBuild, totalQuestions } from '../data'
import { collectionTitleOf } from '../lib/search'
import {
  AI_PROVIDER_PRESETS,
  getAiProviderPreset,
  isLoopbackEndpoint,
  normalizeChatEndpoint,
  normalizeTutorSettings,
  testTutorConnection,
  validateTutorEndpoint,
  type TutorSettings,
} from '../lib/tutor'
import { dateStamp } from '../lib/datetime'
import { downloadCsv, historyToCsv, wrongBookToCsv } from '../lib/csvExport'
import { APP_VERSION, versionLabel } from '../lib/version'
import {
  backupFileName,
  buildBackup,
  downloadBackup,
  parseBackup,
} from '../lib/backup'
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Download,
  Menu,
  RotateCcw,
  Sparkles,
  Upload,
} from '../components/ui/icons'
import { PageHeader } from '../components/ui/sections'

/**
 * 备份恢复的单文件体积上限。
 *
 * 备份是纯文本 JSON，`readAsText` 会整体读入内存再 `JSON.parse`，
 * 没有上限时一个误选的巨型文件会让页面直接卡死。
 * 50MB 对应的题库量（约数十万题）远超单机应用的实际使用范围。
 */
const MAX_BACKUP_BYTES = 50 * 1024 * 1024

export function SettingsPage() {
  const settings = useAppStore((state) => state.settings)
  const setFontScale = useAppStore((state) => state.setFontScale)
  const setAutoNext = useAppStore((state) => state.setAutoNext)
  const setShowSampleBanks = useAppStore((state) => state.setShowSampleBanks)
  const setAllowRemoteImages = useAppStore((state) => state.setAllowRemoteImages)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const bankCount = useAppStore((state) => state.banks.length)
  const resetProgress = useAppStore((state) => state.resetProgress)
  const favorites = useAppStore((state) => state.favorites)
  const wrongBook = useAppStore((state) => state.wrongBook)
  const history = useAppStore((state) => state.history)
  const daily = useAppStore((state) => state.daily)
  const banks = useAppStore((state) => state.banks)
  const papers = useAppStore((state) => state.papers)
  const restoreBackup = useAppStore((state) => state.restoreBackup)
  const persistenceError = useAppStore((state) => state.persistenceError)
  const health = useDataLayer()

  const backupInputRef = useRef<HTMLInputElement>(null)
  const [backupMessage, setBackupMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const [csvMessage, setCsvMessage] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [resetMessage, setResetMessage] = useState('')
  const tutor = normalizeTutorSettings(settings.tutor)
  const [tutorProvider, setTutorProvider] = useState(tutor.provider ?? 'ollama')
  const [tutorEndpoint, setTutorEndpoint] = useState(tutor.endpoint)
  const [tutorModel, setTutorModel] = useState(tutor.model)
  const [tutorApiKey, setTutorApiKey] = useState(tutor.apiKey ?? '')
  const [showTutorKey, setShowTutorKey] = useState(false)
  const [tutorMessage, setTutorMessage] = useState('')
  const [tutorTesting, setTutorTesting] = useState(false)

  useEffect(() => {
    // 设置可能在页面挂载后才从本地数据库 hydrate；这里同步的是外部持久化值。
    setTutorProvider(tutor.provider ?? 'ollama')
    setTutorEndpoint(tutor.endpoint)
    setTutorModel(tutor.model)
    setTutorApiKey(tutor.apiKey ?? '')
  }, [tutor.provider, tutor.endpoint, tutor.model, tutor.apiKey])

  const activePreset = getAiProviderPreset(tutorProvider)
  const tutorStatusTone = tutorMessage.startsWith('连接成功') || tutorMessage.startsWith('已保存')
    ? 'ok'
    : tutorMessage.startsWith('已关闭')
      ? 'info'
      : tutorMessage
        ? 'error'
        : ''
  const normalizedTutorEndpoint = normalizeChatEndpoint(tutorEndpoint)
  const remoteHost = (() => {
    if (!normalizedTutorEndpoint) return ''
    try {
      const url = new URL(normalizedTutorEndpoint)
      return isLoopbackEndpoint(url.toString()) ? '' : url.host
    } catch {
      return ''
    }
  })()

  const applyPreset = (providerId: string) => {
    setTutorProvider(providerId)
    const preset = getAiProviderPreset(providerId)
    if (preset && providerId !== 'custom') {
      setTutorEndpoint(preset.endpoint)
      setTutorModel(preset.model)
    }
    setTutorMessage('')
  }

  const saveTutor = (next: Partial<TutorSettings> = {}) => {
    const candidate: TutorSettings = {
      ...tutor,
      configured: true,
      provider: tutorProvider,
      endpoint: normalizedTutorEndpoint,
      model: tutorModel.trim() || tutor.model,
      apiKey: tutorApiKey.trim(),
      ...next,
    }
    const checked = validateTutorEndpoint(candidate.endpoint)
    if (!checked.ok) {
      setTutorMessage(checked.error ?? '端点不合法。')
      return false
    }
    if (!candidate.model.trim()) {
      setTutorMessage('请填写模型名。')
      return false
    }
    const endpoint = checked.url?.toString() ?? candidate.endpoint
    updateSettings({ tutor: { ...candidate, endpoint, model: candidate.model.trim() } })
    setTutorEndpoint(endpoint)
    setTutorModel(candidate.model.trim())
    setTutorApiKey(candidate.apiKey ?? '')
    setTutorMessage('已保存，模型配置与密钥只在本机生效。')
    return true
  }

  const toggleTutor = () => {
    if (tutor.enabled) {
      updateSettings({ tutor: { ...tutor, enabled: false } })
      setTutorMessage('已关闭「问 Rubbish」单题讲解；AI 出题页仍可使用已保存的模型配置。')
      return
    }
    saveTutor({ enabled: true })
  }

  const testTutor = async () => {
    if (tutorTesting) return
    const checked = validateTutorEndpoint(normalizedTutorEndpoint)
    if (!checked.ok) {
      setTutorMessage(checked.error ?? '端点不合法。')
      return
    }
    const model = tutorModel.trim()
    if (!model) {
      setTutorMessage('请填写模型名。')
      return
    }
    setTutorTesting(true)
    setTutorMessage('')
    const result = await testTutorConnection({
      ...tutor,
      enabled: true,
      configured: true,
      provider: tutorProvider,
      endpoint: checked.url?.toString() ?? normalizedTutorEndpoint,
      model,
      apiKey: tutorApiKey.trim(),
    })
    setTutorMessage(
      result.ok
        ? `连接成功，模型回复：${result.text.slice(0, 40)}`
        : `连接失败：${result.error}`,
    )
    setTutorTesting(false)
  }

  const onResetProgress = async () => {
    if (!window.confirm('确定重置全部学习数据？该操作不可撤销。')) return
    setResetting(true)
    setResetMessage('')
    try {
      await resetProgress()
      setResetMessage('已重置收藏、错题、练习记录与每日统计。')
    } catch (error) {
      setResetMessage(
        `重置失败：${error instanceof Error ? error.message : String(error)}。原数据未被改动，可重试。`,
      )
    } finally {
      setResetting(false)
    }
  }

  const onExportBackup = async () => {
    if (exporting) return
    setExporting(true)
    setBackupMessage('')
    const payload = buildBackup({
      appVersion: APP_VERSION,
      settings,
      favorites,
      wrongBook,
      history,
      daily,
      banks,
      papers,
    })
    const result = await downloadBackup(payload)
    if (result.ok) {
      setBackupMessage(
        result.channel === 'native-share'
          ? `已生成 ${backupFileName()}，请在系统面板中选择保存位置或发送方式。`
          : `已导出 ${backupFileName()}，请妥善保存。`,
      )
    } else {
      setBackupMessage(`导出失败：${result.error}。数据仍在本地，可重试。`)
    }
    setExporting(false)
  }

  const onExportCsv = async (fileName: string, csv: string) => {
    const result = await downloadCsv(fileName, csv)
    setCsvMessage(
      result.ok
        ? result.channel === 'native-share'
          ? '已生成 CSV，请在系统面板中选择保存位置或发送方式。'
          : `已开始下载 ${fileName}。`
        : `导出失败：${result.error}。可重试。`,
    )
  }

  const onRestoreBackup = (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_BACKUP_BYTES) {
      setBackupMessage(
        `备份文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），单次恢复上限 ${MAX_BACKUP_BYTES / 1024 / 1024} MB。`,
      )
      return
    }
    setRestoring(true)
    const reader = new FileReader()
    reader.onload = async () => {
      const raw = String(reader.result ?? '')
      const result = parseBackup(raw)
      if (!result.payload) {
        setBackupMessage(`恢复失败：${result.error}`)
        setRestoring(false)
        return
      }
      const { data } = result.payload
      const summary = `${data.banks.length} 个题库、${data.history.length} 条记录、${Object.keys(data.wrongBook).length} 道错题`
      if (
        !window.confirm(
          `将用备份覆盖本机数据（${summary}）。当前数据会被替换且无法撤销，确定继续？`,
        )
      ) {
        setRestoring(false)
        return
      }
      try {
        // await：落库失败时必须报失败，不能显示「恢复成功」。
        await restoreBackup(data)
        setBackupMessage(`恢复成功：${summary}。`)
      } catch (error) {
        setBackupMessage(
          `恢复失败：${error instanceof Error ? error.message : String(error)}。原数据未被替换，可重试。`,
        )
      } finally {
        setRestoring(false)
      }
    }
    reader.onerror = () => {
      setBackupMessage('读取备份文件失败，请重试。')
      setRestoring(false)
    }
    reader.readAsText(file, 'utf-8')
  }

  return (
    <div className="settings-page">
      <PageHeader
        eyebrow="设置"
        title="按你的习惯调整"
        subtitle="所有设置保存在本机数据库，不涉及账号与云端同步。"
      />

      <section className="settings-group">
        <div className="settings-group-head">
          <h2 className="serif">外观</h2>
          <span>跟随站点外观，字号可单独调整</span>
        </div>
        <div className="settings-row">
          <div>
            <strong>字号</strong>
            <p>放大题干与解析文字，减少长时间阅读疲劳。</p>
          </div>
          <div className="segmented">
            <button
              className={settings.fontScale === 'normal' ? 'active' : ''}
              onClick={() => setFontScale('normal')}
            >
              标准
            </button>
            <button
              className={settings.fontScale === 'large' ? 'active' : ''}
              onClick={() => setFontScale('large')}
            >
              大号
            </button>
          </div>
        </div>
      </section>

      <section className="settings-group">
        <div className="settings-group-head">
          <h2 className="serif">答题</h2>
          <span>练习时的行为</span>
        </div>
        <div className="settings-row">
          <div>
            <strong>自动跳转下一题</strong>
            <p>练习模式下答对后自动进入下一题，适合快速过题。</p>
          </div>
          <button
            role="switch"
            aria-checked={settings.autoNext}
            className={`switch${settings.autoNext ? ' on' : ''}`}
            onClick={() => setAutoNext(!settings.autoNext)}
          >
            <span />
          </button>
        </div>
      </section>

      <section className="settings-group tutor-settings">
        <div className="settings-group-head">
          <h2 className="serif">AI 模型</h2>
          <span>可选 · 自配模型 · 默认关闭</span>
        </div>
        <div className="settings-row">
          <div>
            <strong>开启「问 Rubbish」单题讲解</strong>
            <p>
              在答题解析区出现讲解入口。开启后只把当前题的题干、选项、答案和解析发往你配置的模型，
              不发题库、历史记录或备份；AI 出题页共用这份模型配置，练习记录仍默认只存本机。
            </p>
          </div>
          <button
            role="switch"
            aria-checked={tutor.enabled}
            className={`switch${tutor.enabled ? ' on' : ''}`}
            onClick={toggleTutor}
          >
            <span />
          </button>
        </div>
        <div className="tutor-settings-form">
          <div className="tutor-settings-intro">
            <Sparkles />
            <div>
              <strong>Rubbish 刷题不内置模型，也不代管密钥</strong>
              <p>
                选一个预设，或填任意 OpenAI 兼容接口。请求从浏览器直接发往你填的服务，
                不经过 Rubbish 服务器；API Key 只保存在本机数据库，导出备份时也会被剥掉。
              </p>
            </div>
          </div>
          <label className="tutor-field">
            <span>模型服务</span>
            <select
              value={tutorProvider}
              onChange={(event) => applyPreset(event.target.value)}
              aria-label="模型服务预设"
            >
              {AI_PROVIDER_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
          {activePreset ? <p className="tutor-settings-note">{activePreset.hint}</p> : null}
          <label className="tutor-field">
            <span>接口地址（OpenAI 兼容）</span>
            <input
              type="url"
              value={tutorEndpoint}
              onChange={(event) => {
                setTutorEndpoint(event.target.value)
                setTutorProvider('custom')
              }}
              placeholder="https://api.deepseek.com/v1/chat/completions"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </label>
          <label className="tutor-field">
            <span>模型名</span>
            <input
              type="text"
              value={tutorModel}
              onChange={(event) => setTutorModel(event.target.value)}
              placeholder="deepseek-chat / qwen-plus / glm-4-flash"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </label>
          <label className="tutor-field">
            <span>API Key（本机 Ollama 可留空）</span>
            <div className="tutor-key-row">
              <input
                type={showTutorKey ? 'text' : 'password'}
                value={tutorApiKey}
                onChange={(event) => setTutorApiKey(event.target.value)}
                placeholder="sk-…只保存在本机，不会上传"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="button button-ghost button-sm"
                onClick={() => setShowTutorKey((value) => !value)}
                aria-label={showTutorKey ? '隐藏 API Key' : '显示 API Key'}
              >
                {showTutorKey ? '隐藏' : '显示'}
              </button>
            </div>
          </label>
          {remoteHost ? (
            <p className="tutor-settings-warning" role="note">
              当前是远程模型（{remoteHost}）：讲解和出题会把题干或你的作答直接发往该服务。
              请确认你信任这个服务，并确认它允许浏览器跨域调用（CORS）；API Key 不会发给 Rubbish。
            </p>
          ) : (
            <p className="tutor-settings-note">
              当前是本机回环模型：题目不会离开这台设备；如需远程模型，把上面的地址改成服务商端点即可。
            </p>
          )}
          <div className="tutor-settings-actions">
            <button className="button button-primary button-sm" onClick={() => saveTutor()}>
              保存设置
            </button>
            <button
              className="button button-ghost button-sm"
              onClick={() => void testTutor()}
              disabled={tutorTesting}
            >
              {tutorTesting ? '测试中…' : '测试连接'}
            </button>
            <Link to="/ai" className="button button-ghost button-sm">
              AI 出题 <ArrowRight />
            </Link>
            {tutorMessage ? (
              <span
                className={`settings-inline-note tutor-status tutor-status-${tutorStatusTone}`}
                role={tutorStatusTone === 'error' ? 'alert' : 'status'}
              >
                {tutorStatusTone === 'ok' ? <CircleCheck /> : null}
                {tutorStatusTone === 'error' ? <CircleAlert /> : null}
                {tutorMessage}
              </span>
            ) : null}
          </div>
          <p className="tutor-settings-boundary">
            模型不可用时会自动退回题库解析或本地关键词判分；AI 出题与批改不会改变已有题库与练习记录。
            只有你在 AI 出题结果页点「上传记录」，题目、作答与评分才会保存到 Rubbish 后端，方便换设备查看。
            Android 端连接 http://127.0.0.1 需要允许明文回环，已在应用内配置。
          </p>
        </div>
      </section>

      <section className="settings-group">
        <div className="settings-group-head">
          <h2 className="serif">题库</h2>
          <span>内容来源</span>
        </div>
        {isBareContentBuild ? (
          <div className="settings-row">
            <div>
              <strong>内置题库</strong>
              <p>当前是无内置内容构建，只包含你自己导入的题库。</p>
            </div>
          </div>
        ) : (
          <div className="settings-row">
            <div>
              <strong>显示内置题库</strong>
              <p>
                32 个内置题库每库至少 20 题，覆盖入门到进阶，打开就能练。关闭后题库总览只显示你导入的题库。
              </p>
            </div>
            <button
              role="switch"
              aria-checked={settings.showSampleBanks}
              className={`switch${settings.showSampleBanks ? ' on' : ''}`}
              onClick={() => setShowSampleBanks(!settings.showSampleBanks)}
            >
              <span />
            </button>
          </div>
        )}
        <div className="settings-row">
          <div>
            <strong>允许远程图片</strong>
            <p>
              关闭时只显示随题库内嵌的图片；开启后才会加载 http(s) 外链，第三方服务器可能得知你正在做哪道题。
            </p>
          </div>
          <button
            role="switch"
            aria-checked={settings.allowRemoteImages}
            className={`switch${settings.allowRemoteImages ? ' on' : ''}`}
            onClick={() => setAllowRemoteImages(!settings.allowRemoteImages)}
          >
            <span />
          </button>
        </div>
        <div className="settings-row">
          <div>
            <strong>导入题库</strong>
            <p>
              当前已导入 {bankCount} 个题库。支持 JSON / CSV，逐行校验后保存在本机。
            </p>
          </div>
          <Link to="/import" className="button button-ghost button-sm">
            <Upload /> 去导入
          </Link>
        </div>
      </section>

      <section className="settings-group">
        <div className="settings-group-head">
          <h2 className="serif">数据</h2>
          <span>保存在本机</span>
        </div>
        <div className="settings-data">
          <div>
            <strong className="mono">{bankCount}</strong>
            <span>导入题库</span>
          </div>
          <div>
            <strong className="mono">{collections.length}</strong>
            <span>内置题库</span>
          </div>
          <div>
            <strong className="mono">{totalQuestions}</strong>
            <span>内置题目</span>
          </div>
          <div>
            <strong className="mono">{favorites.length}</strong>
            <span>收藏</span>
          </div>
          <div>
            <strong className="mono">{Object.keys(wrongBook).length}</strong>
            <span>错题</span>
          </div>
          <div>
            <strong className="mono">{history.length}</strong>
            <span>练习记录</span>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <strong>导出练习数据</strong>
            <p>成绩记录与错题清单导出为 CSV，可用 Excel 打开，跨设备留档。</p>
            {csvMessage ? (
              <p className="settings-inline-note" role="status">
                {csvMessage}
              </p>
            ) : null}
          </div>
          <div className="settings-row-actions">
            <button
              className="button button-ghost button-sm"
              disabled={history.length === 0}
              onClick={() => void onExportCsv(`成绩记录-${dateStamp()}.csv`, historyToCsv(history))}
            >
              <Download /> 成绩
            </button>
            <button
              className="button button-ghost button-sm"
              disabled={Object.keys(wrongBook).length === 0}
              onClick={() =>
                void onExportCsv(
                  `错题清单-${dateStamp()}.csv`,
                  wrongBookToCsv(
                    wrongBook,
                    (id) => {
                      const question = getQuestion(id)
                      return question
                        ? { stem: question.stem, collectionId: question.collectionId, wrongCount: wrongBook[id]?.wrongCount ?? 0, lastWrongAt: wrongBook[id]?.lastWrongAt ?? 0 }
                        : undefined
                    },
                    (collectionId) => collectionTitleOf(collectionId) || '我的题库',
                  ),
                )
              }
            >
              <Download /> 错题
            </button>
          </div>
          {/* 消息已放在左侧说明列，避免第三列把设置行挤成三段。 */}
        </div>
        <div className="settings-row">
          <div>
            <strong>本地数据库</strong>
            <p>
              {health.degraded
                ? health.message
                : `数据存放在${health.location}，关闭应用后仍保留，全程不经过网络。`}
            </p>
            {persistenceError ? (
              <p className="settings-inline-note" role="alert">
                最近一次保存失败：{persistenceError}
              </p>
            ) : null}
          </div>
          <div className="settings-row-actions">
            <span className="mono settings-driver">{health.driver}</span>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <strong>完整备份与恢复</strong>
            <p>
              导出一个 JSON 备份，包含全部题库、错题、收藏、记录、组卷历史与设置。
              换设备、清理浏览器数据或卸载应用前先导出，可在任意设备恢复。
            </p>
            {backupMessage ? (
              <p className="settings-inline-note" role="status">
                {backupMessage}
              </p>
            ) : null}
          </div>
          <div className="settings-row-actions">
            <button
              className="button button-ghost button-sm"
              onClick={() => void onExportBackup()}
              disabled={exporting}
            >
              <Download /> {exporting ? '导出中…' : '导出备份'}
            </button>
            <button
              className="button button-ghost button-sm"
              disabled={restoring}
              onClick={() => backupInputRef.current?.click()}
            >
              <Upload /> {restoring ? '正在恢复…' : '恢复备份'}
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json,application/octet-stream"
              className="visually-hidden"
              onChange={(event) => {
                onRestoreBackup(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>
        </div>
        <div className="settings-row">
          <div>
            <strong>重置学习数据</strong>
            <p>清空收藏、错题、练习记录与每日统计，设置保持不变。</p>
            {resetMessage ? (
              <p className="settings-inline-note" role="status">
                {resetMessage}
              </p>
            ) : null}
          </div>
          <button
            className="button button-ghost button-sm"
            onClick={() => void onResetProgress()}
            disabled={resetting}
          >
            <RotateCcw /> {resetting ? '重置中…' : '重置'}
          </button>
        </div>
      </section>

      <section className="settings-group about-group">
        <div className="settings-group-head">
          <h2 className="serif">关于 Rubbish 刷题</h2>
          <span>版本 {versionLabel(APP_VERSION)}</span>
        </div>
        <p className="about-copy">
          Rubbish 刷题是内嵌在站内的本地优先题库：导入自有题库后，可在浏览器中离线练习、模拟考试和复习错题。
          学习数据保存在本机，不上传、不需要注册。
        </p>
        <div className="about-links">
          <Link to="/catalog" className="text-link">
            浏览题库 <ArrowRight />
          </Link>
          <span className="about-tech">
            <Menu /> React 19 · Vite · TypeScript
          </span>
        </div>
      </section>

    </div>
  )
}
