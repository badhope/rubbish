import { Link } from '@tanstack/react-router'
import { ArrowRight, Sparkles } from 'lucide-react'

import { useLang } from '@/lib/i18n'

/**
 * 站内工具的两个正门：Rubbish 学术助手与 Rubbish 刷题。
 * 首页和工具库共用同一对入口，避免它们只藏在分类书架第二层。
 */
export function OnsiteTools({ tight = false }: { tight?: boolean }) {
  const en = useLang() === 'en'
  return (
    <section
      className={tight ? 'onsite-pair onsite-pair-tight' : 'onsite-pair'}
      aria-label={en ? 'On-site tools' : '站内工具'}
    >
      <Link to="/toolbox/academic" className="onsite-card onsite-card-academic">
        <span className="onsite-seal" aria-hidden="true">
          <Sparkles className="h-5 w-5" />
        </span>
        <span className="onsite-copy">
          <span className="onsite-kicker">
            {en ? 'On-site assistant · Rubbish' : '站内学术助手 · Rubbish'}
          </span>
          <span className="onsite-title">
            {en ? 'Rubbish Academic Assistant' : 'Rubbish 学术助手'}
          </span>
          <span className="onsite-note">
            {en
              ? 'Chat, research logs, projects, tasks, references and citation tools on one desk; your records stay with your account.'
              : '对话、研究日志、项目、待办、文献库与引用工具，都收在同一张书桌；资料只属于你的账号。'}
          </span>
        </span>
        <span className="onsite-cta">
          {en ? 'Open assistant' : '打开学术助手'}
          <ArrowRight aria-hidden="true" />
        </span>
      </Link>
      <Link to="/practice" className="onsite-card onsite-card-practice">
        <span className="onsite-seal" aria-hidden="true">
          题
        </span>
        <span className="onsite-copy">
          <span className="onsite-kicker">
            {en ? 'Assistant specialty · Rubbish Practice' : '学术助手专项 · Rubbish 刷题'}
          </span>
          <span className="onsite-title">
            {en
              ? 'Finish a set without waiting for the network'
              : '想练一套的时候，不必先联网'}
          </span>
          <span className="onsite-note">
            {en
              ? '32 question banks and 641 questions come with the site; practice, mock exams and review stay in your browser.'
              : '32 个题库、641 道题随站备好；练习、模考、错题复习都在本机完成，记录只留在浏览器里。'}
          </span>
        </span>
        <span className="onsite-cta">
          {en ? 'Open practice plugin' : '打开刷题专项'}
          <ArrowRight aria-hidden="true" />
        </span>
      </Link>
    </section>
  )
}