import { Link } from '@tanstack/react-router'
import { ArrowRight, ClipboardCheck, WifiOff } from 'lucide-react'

import { useLang } from '@/lib/i18n'

interface PracticeItem {
  slug: string
  name: string
  url: string
  summary: string
  caveat: string
}

const FALLBACK = {
  slug: 'tixing',
  name: 'Rubbish 刷题 · 离线题库',
  url: '/practice/',
  summary:
    '把题库装进口袋：32 个题库、641 道题随站预置，支持导入 Excel、Word、PDF 自建题库，练习、模考与错题复习都在本机完成。',
  caveat:
    '免费、无账号，题目与练习记录默认只留在本机浏览器；AI 出题与批改需自接模型，模型配置与 API Key 也只存本机，想云端留存时才需登录上传。',
}

/**
 * 工具库「刷题」书架顶上的一张站内工具主卡：Rubbish 刷题由本站自己托管，
 * 不再是一个外跳链接。左边讲清它是什么、代价是什么，右边压一张答题卡纸样，
 * 让这一格和外面的题库列表一眼分得开。
 */
export function PracticeBanner({ item }: { item?: PracticeItem }) {
  const en = useLang() === 'en'
  const tool = item ?? FALLBACK
  const href = tool.url || '/practice/'
  const titleId = 'practice-banner-title'
  return (
    <section aria-labelledby={titleId} className="practice-banner">
      <span aria-hidden className="practice-banner-rule" />
      <div className="practice-banner-copy">
        <p className="practice-banner-kicker">
          {en ? 'Assistant specialty' : '学术助手专项'} ·{' '}
          {en ? 'Self-hosted practice' : '站内刷题'}
        </p>
        <h2 id={titleId} className="practice-banner-title">
          {en ? 'Rubbish Practice · Offline Question Bank' : 'Rubbish 刷题'}
        </h2>
        <p className="practice-banner-lead">
          {en
            ? 'Put the question bank in your pocket; finish a set even with the Wi-Fi off.'
            : '把题库装进口袋，断网也能坐下来做完一套。'}
        </p>
        <p className="practice-banner-note">
          {en
            ? '32 built-in banks and 641 questions come with the site. Import Excel, Word or PDF to build your own; practice, mock exams and wrong-question review all run in your browser. Bring your own model to generate and grade AI practice sets; questions and records stay local unless you upload them.'
            : '32 个题库、641 道题已经随站备好；练习、模考、错题复习都在本机完成，也能导入 Excel、Word、PDF 自建题库。没有账号，不联网也能用，记录只留在浏览器里。'}
        </p>
        <p className="practice-banner-caveat">
          <strong>{en ? 'Cost' : '代价'}</strong>
          {tool.caveat || FALLBACK.caveat}
        </p>
        <div className="practice-banner-actions">
          <Link to={href} className="practice-banner-cta">
            {en ? 'Open Rubbish Practice' : '打开 Rubbish 刷题'}
            <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
          <Link
            to="/toolbox/$slug"
            params={{ slug: tool.slug }}
            className="practice-banner-link"
          >
            {en ? 'Usage notes' : '看题库说明'}
          </Link>
          <span className="practice-banner-meta">
            <WifiOff aria-hidden className="h-3.5 w-3.5" />
            {en ? 'Installed on this site' : '已装进站内 · 无需注册'}
          </span>
        </div>
      </div>
      <div aria-hidden className="practice-banner-card">
        <div className="practice-banner-card-head">
          <span className="practice-banner-card-tag">
            <ClipboardCheck className="h-3.5 w-3.5" />
            {en ? 'Answer sheet' : '答题卡'}
          </span>
          <span className="practice-banner-card-no">NO. 01</span>
        </div>
        <div className="practice-banner-card-grid">
          {['A', 'B', 'C', 'D'].map((option, row) => (
            <div key={option} className="practice-banner-card-row">
              <span className="practice-banner-card-index">
                {String(row + 1).padStart(2, '0')}
              </span>
              <span>{en ? 'Item' : '题'} {row + 1}</span>
              <span className="practice-banner-card-bubbles">
                {['A', 'B', 'C', 'D'].map((bubble) => (
                  <i
                    key={bubble}
                    className={
                      bubble === ['B', 'A', 'D', 'C'][row]
                        ? 'practice-banner-bubble is-filled'
                        : 'practice-banner-bubble'
                    }
                  >
                    {bubble}
                  </i>
                ))}
              </span>
            </div>
          ))}
        </div>
        <div className="practice-banner-card-stats">
          <div>
            <strong>32</strong>
            <span>{en ? 'banks' : '个题库'}</span>
          </div>
          <div>
            <strong>641</strong>
            <span>{en ? 'questions' : '道题'}</span>
          </div>
          <div>
            <strong>0</strong>
            <span>{en ? 'cloud calls' : '云端上传'}</span>
          </div>
        </div>
      </div>
    </section>
  )
}