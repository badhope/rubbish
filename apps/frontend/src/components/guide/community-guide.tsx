import { Link } from '@tanstack/react-router'
import { ArrowRight, Bookmark, Flag, Keyboard, LogIn, MessagesSquare, PenLine, Settings } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { RevealSection } from '@/components/common/reveal-section'
import { Button } from '@/components/ui/button'
import type { Lang } from '@/lib/i18n'

const STEPS = [
  {
    icon: MessagesSquare,
    zh: { title: '先读', body: '先看首页与讨论问答里的公开内容。受地区访问策略影响，匿名可见范围不同；登录后读全文不受限。' },
    en: { title: 'Read first', body: 'Start with public items on the home page and in Discussions & Q&A. Anonymous access depends on region; signing in removes the limit.' },
  },
  {
    icon: LogIn,
    zh: { title: '登录', body: '邮箱验证码或密码都行。登录后才有提问、回答、回应、收藏和举报入口。' },
    en: { title: 'Sign in', body: 'Use an email code or a password. Asking, answering, replying, bookmarking, and reporting all appear after sign-in.' },
  },
  {
    icon: PenLine,
    zh: { title: '提问与回应', body: '点讨论问答的「说一句」发帖或提问，选分区、写标题、写正文。标题按回车会跳到正文；长文请走写一篇入口。' },
    en: { title: 'Ask and reply', body: 'Use “Say a line” in the Forum to post or ask: pick a section, write a title and body. Press Enter in the title to jump to the body. Long pieces belong in the writing flow.' },
  },
  {
    icon: Keyboard,
    zh: { title: '写一篇', body: '研究长文、荒诞写作、自由创作三种主题共用写作品入口；先选主题，可以套模板。写完后可直接发布或提交评审，也可以先点预览看看效果。' },
    en: { title: 'Write a piece', body: 'Research papers, absurd writing and free writing share one writing flow; pick a theme and start from a template if useful. Publish or submit for review directly, or preview the result first.' },
  },
]

const BASICS = [
  {
    zh: ['分区怎么选', '选最具体的子分区；父分区会自动汇总子分区的主题帖。拿不准就选「站务与反馈」问一句。'],
    en: ['Which section?', 'Choose the most specific sub-section; parent sections collect their children automatically. If unsure, ask in Site & feedback.'],
  },
  {
    zh: ['提问与采纳', '问题写清背景、已经试过什么、卡在哪里；回答按「已采纳 → 质量分 → 时间」排序，提问者可以采纳一个回答并说明理由。'],
    en: ['Asking and accepting', 'State the background, what you tried, and where you are stuck. Answers sort by accepted first, then quality and time; the asker may accept one answer with a short reason.'],
  },
  {
    zh: ['草稿在哪', '论坛草稿保存在本机浏览器，换设备不同步，发帖前别清站点数据；作品编辑器会同时保存本机并同步账号云端，换设备登录同一账号可恢复。'],
    en: ['Where are drafts?', 'Forum drafts stay in this browser and do not sync across devices, so do not clear site data before posting. The work editor also saves to your account cloud draft, so signing in on another device restores it.'],
  },
  {
    zh: ['图片和表情', '正文下方有「表情」和「图片」；图片会传到站内存储，正文里只留一个链接。'],
    en: ['Images and emoji', '“Emoji” and “Image” sit below the body. Images upload to site storage; the body keeps only a link.'],
  },
  {
    zh: ['编辑和删除', '自己的主题帖可以在详情页编辑；被站务锁定后不能再改，但可以继续读。已公开作品可提交修订。'],
    en: ['Edit and delete', 'You can edit your own thread on its detail page. Once a moderator locks it, editing stops, but reading continues. Published works can be revised.'],
  },
  {
    zh: ['举报与申诉', '帖子、回复、评论、作品与成员主页都有举报入口。被处理内容可在 7 天内到「申诉」页提交一次，由未参与原判的站务复核。'],
    en: ['Reports and appeals', 'Threads, replies, comments, works and profiles all have a report entry. An author acted on may appeal once within seven days on the Appeals page; a moderator who took no part reviews it.'],
  },
]

const WHO = [
  {
    zh: ['举报处理', '站务按类型分派：隐私与侵权优先，广告和灌水其次。简单举报 48 小时内处理，复杂争议通常在 7 个工作日内给出结果。'],
    en: ['Report handling', 'Moderators triage by type: privacy and infringement first, advertising and flooding second. Simple reports are handled within 48 hours; complex disputes usually conclude within seven working days.'],
  },
  {
    zh: ['内容维护', '合并重复主题帖、移到其他分区、锁定争执主题帖；不替作者改正文。'],
    en: ['Content maintenance', 'Merge duplicate threads, move them to another section, lock heated threads; we do not rewrite an author\'s body.'],
  },
  {
    zh: ['规则变更', '规则与规范更新会在指南页和站内公告注明日期；写作规范改版后，作者需重新确认当版规范再发布。'],
    en: ['Rule changes', 'Rule and guideline updates are dated in the Guide and in site announcements. After a revision, authors reconfirm the current writing rules before publishing.'],
  },
]

export function CommunityGuide({ lang }: { lang: Lang }) {
  const en = lang === 'en'
  return (
    <div className="mx-auto max-w-4xl">
      <Link
        to="/forum"
        className="mb-4 inline-flex items-center text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowRight className="mr-1 h-4 w-4 rotate-180" />
        {en ? 'Back to the Forum' : '返回讨论问答'}
      </Link>

      <PageHeader
        headingLevel={2}
        title={en ? 'Taking part in Scientific Intelligence Sec.6' : '在讨论问答说话'}
        description={en ? 'From reading to speaking and writing. Sign in to take part; no application needed.' : '从读到说，再到写完一篇。登录即可参与，不必先申请。'}
        actions={
          <Button asChild>
            <Link to="/forum" search={{ compose: 1 }}>
              {en ? 'Say a line' : '说一句'}
              <ArrowRight className="ml-1 h-4 w-4" />
            </Link>
          </Button>
        }
      />

      <div className="space-y-10">
        <RevealSection>
          <div className="grid gap-4 sm:grid-cols-4">
            {STEPS.map(({ icon: Icon, zh, en: copyEn }) => {
              const copy = en ? copyEn : zh
              return (
                <div key={copy.title} className="border-t pt-4">
                  <Icon className="h-5 w-5 text-primary" />
                  <p className="mt-2 text-sm font-medium">{copy.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{copy.body}</p>
                </div>
              )
            })}
          </div>
        </RevealSection>

        <RevealSection>
          <h2 className="text-xl font-medium">{en ? 'A few common questions' : '几个常问的事'}</h2>
          <div className="mt-4 divide-y border-y">
            {BASICS.map(({ zh, en: copyEn }) => {
              const [title, body] = en ? copyEn : zh
              return (
                <div key={title} className="grid gap-1 py-3.5 sm:grid-cols-[8rem_1fr] sm:gap-4">
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              )
            })}
          </div>
        </RevealSection>

        <RevealSection>
          <h2 className="text-xl font-medium">{en ? 'Who runs this place' : '这里谁在管'}</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {WHO.map(({ zh, en: copyEn }) => {
              const [title, body] = en ? copyEn : zh
              return (
                <div key={title} className="border-t pt-3">
                  <p className="text-sm font-medium">{title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </div>
              )
            })}
          </div>
        </RevealSection>

        <RevealSection className="flex flex-wrap gap-4 border-t pt-5 text-sm">
          <Link to="/forum" className="inline-flex items-center gap-1 text-primary hover:underline">
            <MessagesSquare className="h-4 w-4" /> {en ? 'Back to the Forum' : '回讨论问答'}
          </Link>
          <Link to="/guide" search={{ tab: 'authors' }} className="inline-flex items-center gap-1 text-primary hover:underline">
            <PenLine className="h-4 w-4" /> {en ? 'Write a piece' : '写一篇'}
          </Link>
          <Link to="/guide" search={{ tab: 'policies' }} className="inline-flex items-center gap-1 text-primary hover:underline">
            <Flag className="h-4 w-4" /> {en ? 'Boundaries and enforcement' : '边界与处理'}
          </Link>
          <Link to="/appeals" className="inline-flex items-center gap-1 text-primary hover:underline">
            <Flag className="h-4 w-4" /> {en ? 'Appeals' : '申诉'}
          </Link>
          <Link
            to="/me"
            search={{ tab: 'library', section: 'bookmarks' }}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <Bookmark className="h-4 w-4" /> {en ? 'My bookmarks' : '我的收藏'}
          </Link>
          <Link
            to="/me"
            search={{ tab: 'settings', section: 'security' }}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <Settings className="h-4 w-4" /> {en ? 'Settings' : '设置'}
          </Link>
        </RevealSection>
      </div>
    </div>
  )
}