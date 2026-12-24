import { Link } from '@tanstack/react-router'
import { ArrowRight, Bookmark, Flag, Keyboard, LogIn, MessagesSquare, PenLine, Settings } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { RevealSection } from '@/components/common/reveal-section'
import { Button } from '@/components/ui/button'
import type { Lang } from '@/lib/i18n'

const STEPS = [
  {
    icon: MessagesSquare,
    zh: { title: '先读', body: '登录后先读主题帖和公开作品。遇到想接的话，可以直接参与楼层互动。' },
    en: { title: 'Read first', body: 'After signing in, read threads and public works. When a line asks for a reply, join the thread directly.' },
  },
  {
    icon: LogIn,
    zh: { title: '登录', body: '邮箱验证码或密码都行。登录后才有说话、回应、收藏和举报入口。' },
    en: { title: 'Sign in', body: 'Use an email code or a password. Speaking, replying, bookmarking, and reporting all appear after sign-in.' },
  },
  {
    icon: PenLine,
    zh: { title: '说话', body: '点讨论问答的「说一句」，选分区、写标题、写正文。标题按回车会跳到正文；长文请走写一篇入口。' },
    en: { title: 'Speak', body: 'In the Forum, choose “Say a line,” pick a section, write a title and body. Press Enter in the title to jump to the body. Long pieces belong in the writing flow.' },
  },
  {
    icon: Keyboard,
    zh: { title: '继续接', body: '正文写完后按 Ctrl / ⌘ + Enter 发出；也可以点底部「说一句」。发完还能回来补记录。' },
    en: { title: 'Keep going', body: 'Press Ctrl / ⌘ + Enter to post when the body is ready, or use “Say a line” at the bottom. You can come back and add notes later.' },
  },
]

const BASICS = [
  {
    zh: ['分区怎么选', '选最具体的子分区；父分区会自动汇总子分区的主题帖。拿不准就选「站务与反馈」问一句。'],
    en: ['Which section?', 'Choose the most specific sub-section; parent sections collect their children automatically. If unsure, ask in Site & feedback.'],
  },
  {
    zh: ['草稿在哪', '编辑器会自动把标题和正文存在本机浏览器；换设备不会同步，发布前别清站点数据。'],
    en: ['Where are drafts?', 'The editor saves the title and body in this browser. They do not sync across devices; do not clear site data before publishing.'],
  },
  {
    zh: ['图片和表情', '正文下方有「表情」和「图片」；图片会传到站内存储，正文里只留一个链接。'],
    en: ['Images and emoji', '“Emoji” and “Image” sit below the body. Images upload to site storage; the body keeps only a link.'],
  },
  {
    zh: ['编辑和删除', '自己的主题帖可以在详情页编辑；被站务锁定后不能再改，但可以继续读。'],
    en: ['Edit and delete', 'You can edit your own thread on its detail page. Once a moderator locks it, editing stops, but reading continues.'],
  },
  {
    zh: ['收藏和关注', '主题帖右上角收藏；作者主页可以关注。关注后新的楼层互动会进你的通知与推荐。'],
    en: ['Bookmarks and follows', 'Bookmark a thread from its top-right corner; follow an author from their profile. New replies then reach your notifications and recommendations.'],
  },
  {
    zh: ['举报', '主题帖、楼层互动、成员主页都有举报入口。选类型、写理由，站务会在后台处理。'],
    en: ['Reports', 'Threads, replies, and member profiles all have a report entry. Choose a type and give a reason; operators handle it in the back office.'],
  },
]

const WHO = [
  {
    zh: ['举报处理', '站务按类型分派：隐私与侵权优先，广告和灌水其次。处理结果会留在审计记录里。'],
    en: ['Report handling', 'Operators triage by type: privacy and infringement first, advertising and flooding second. Every outcome stays in the audit log.'],
  },
  {
    zh: ['内容维护', '合并重复主题帖、移到其他分区、锁定争执主题帖；不替作者改正文。'],
    en: ['Content maintenance', 'Merge duplicate threads, move them to another section, lock heated threads; we do not rewrite an author\'s body.'],
  },
  {
    zh: ['规则变更', '边界与处理更新会发公告；规则变更提前 14 天公示。'],
    en: ['Rule changes', 'Boundary and enforcement updates are announced. Changes are posted 14 days before they take effect.'],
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
        title={en ? 'Talking in the Forum' : '在讨论问答说话'}
        description={en ? 'From reading to speaking in four steps. Sign in to speak; no application needed.' : '从读到说，四步就够。登录即可说话，不必先申请。'}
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
          <Link to="/me" className="inline-flex items-center gap-1 text-primary hover:underline">
            <Bookmark className="h-4 w-4" /> {en ? 'My bookmarks' : '我的收藏'}
          </Link>
          <Link to="/me" search={{ tab: 'settings' }} className="inline-flex items-center gap-1 text-primary hover:underline">
            <Settings className="h-4 w-4" /> {en ? 'Settings' : '设置'}
          </Link>
        </RevealSection>
      </div>
    </div>
  )
}
