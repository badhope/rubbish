import { ArrowRight } from 'lucide-react'

import { useLang } from '@/lib/i18n'

/**
 * 首页的站内刷题入口：首页栏目多，题小星不能只埋在「工具库 → 刷题」第二层。
 * 一条窄带讲清是什么、有多少题、能离线用，点整条直接进 /practice/。
 */
export function HomePracticeEntry() {
  const en = useLang() === 'en'
  return (
    <a
      href="/practice/"
      className="home-practice-entry"
      aria-label={en ? 'Open TiXing offline question bank' : '打开题小星离线题库'}
    >
      <span className="home-practice-seal" aria-hidden="true">
        题
      </span>
      <span className="home-practice-copy">
        <span className="home-practice-kicker">
          {en ? 'On-site practice' : '站内刷题'} · {en ? 'TiXing' : '题小星'}
        </span>
        <span className="home-practice-title">
          {en
            ? 'Finish a set without waiting for the network'
            : '想练一套的时候，不必先联网'}
        </span>
        <span className="home-practice-note">
          {en
            ? '32 question banks and 641 questions are included; practice, mock exams and review run in your browser, with records kept on your device.'
            : '32 个题库、641 道题随站备好；练习、模考、错题复习都在本机完成，记录只留在浏览器里。'}
        </span>
      </span>
      <span className="home-practice-cta">
        {en ? 'Open TiXing' : '去刷题'}
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </span>
    </a>
  )
}