import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, BookOpen, GraduationCap, Mail, MessagesSquare, PenLine } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { RevealSection } from '@/components/common/reveal-section'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useLang } from '@/lib/i18n'

export const Route = createFileRoute('/invite')({
  component: InvitePage,
})

// 公开邀请落地页：冷邮件邀请函的承接面。只陈述事实与入口，不做营销承诺。
function InvitePage() {
  const en = useLang() === 'en'
  return (
    <div className="invite-page mx-auto w-full max-w-[1100px]">
      <Link
        to="/"
        className="mb-4 inline-flex items-center text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="mr-1 h-4 w-4" />
        {en ? 'Back to home' : '返回首页'}
      </Link>

      <PageHeader
        title={en ? 'An invitation to Rubbish' : '一封来自 Rubbish 的邀请'}
        description={
          en
            ? 'A public, non-profit home for serious-but-absurd research writing. This page is the landing point for our mailed invitations — not an advertisement.'
            : '一个公开、非营利的「认真到荒诞」研究写作社区。本页是纸质/邮件邀请函的承接面，不是广告。'
        }
      />

      <div className="space-y-10">
        <RevealSection className="max-w-3xl">
          <p className="text-lg leading-relaxed">
            {en
              ? 'Rubbish publishes work that is methodologically serious but deliberately odd: failed replications, negative results, satirical papers, unfinished essays. Everything is public, archived and citable; nothing is paywalled.'
              : 'Rubbish 收录方法上认真、选题上故意古怪的作品：失败复现、阴性结果、讽刺论文、未竟随笔。全部公开、归档、可引用，不设付费墙。'}
          </p>
        </RevealSection>

        <RevealSection>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="space-y-2 pt-6">
                <GraduationCap className="h-6 w-6 text-primary" />
                <h3 className="font-semibold">{en ? 'Who we invite' : '我们在邀请谁'}</h3>
                <p className="text-sm text-muted-foreground">
                  {en
                    ? 'Graduate students, early-career researchers and active independent writers — especially those whose work does not fit conventional venues.'
                    : '研究生、青年研究者与活跃的独立写作者——尤其是作品难以放进常规期刊的人。'}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-2 pt-6">
                <BookOpen className="h-6 w-6 text-primary" />
                <h3 className="font-semibold">{en ? 'What you get' : '你能得到什么'}</h3>
                <p className="text-sm text-muted-foreground">
                  {en
                    ? 'A public archive with stable links, an editorial review that respects your voice, and a forum where problems and failures are welcome.'
                    : '带稳定链接的公开归档、尊重作者语气的编辑审核，以及一个欢迎问题与失败的论坛。'}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-2 pt-6">
                <Mail className="h-6 w-6 text-primary" />
                <h3 className="font-semibold">{en ? 'No pressure' : '来去自由'}</h3>
                <p className="text-sm text-muted-foreground">
                  {en
                    ? 'The invitation is one-off. If it is not for you, ignore it — we will not mail you again. Replies go to a real editor, not a no-reply box.'
                    : '邀请只发一次。不合适忽略即可，不会再寄。回信会到真实编辑手里，不是 no-reply 信箱。'}
                </p>
              </CardContent>
            </Card>
          </div>
        </RevealSection>

        <RevealSection className="max-w-3xl">
          <h2 className="mb-3 text-xl font-semibold">{en ? 'Three ways in' : '三个入口'}</h2>
          <ul className="space-y-3 text-sm leading-relaxed">
            <li className="flex items-start gap-2">
              <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                {en ? 'Submit a piece: ' : '投一篇稿：'}
                <Link to="/write" className="text-primary underline-offset-4 hover:underline">
                  {en ? 'open the submission desk' : '打开投稿台'}
                </Link>
                {en ? ' (account required).' : '（需登录）。'}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <MessagesSquare className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                {en ? 'Talk first: ' : '先说话：'}
                <Link to="/forum" className="text-primary underline-offset-4 hover:underline">
                  {en ? 'the forum' : '主题论坛'}
                </Link>
                {en ? ' — problems, failures and team-ups all live here.' : '——问题、失败与组队都在这里。'}
              </span>
            </li>
            <li className="flex items-start gap-2">
              <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                {en ? 'Just read: ' : '只读也行：'}
                <Link to="/catalog" className="text-primary underline-offset-4 hover:underline">
                  {en ? 'browse the archive' : '浏览内容库'}
                </Link>
                {en ? ' without an account.' : '，无需账号。'}
              </span>
            </li>
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild>
              <Link to="/register">
                {en ? 'Create an account' : '注册账号'}
                <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/guide" search={{ tab: 'start' }}>
                {en ? 'Read the guide' : '阅读指南'}
              </Link>
            </Button>
          </div>
        </RevealSection>
      </div>
    </div>
  )
}