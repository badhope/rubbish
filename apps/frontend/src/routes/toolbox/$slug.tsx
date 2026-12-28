import { useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Loader2, MessageSquare } from 'lucide-react'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { useAuthStore } from '@/lib/auth'
import { useLang } from '@/lib/i18n'
import { extractError } from '@/lib/utils'
import { mediaThumb } from '@/lib/media'
import {
  TOOLBOX_CATEGORY_CHIP,
  TOOLBOX_CATEGORY_RULE_ON_DARK,
  TOOLBOX_OFFICIAL_CHIP,
  TOOLBOX_OFFICIAL_RULE_ON_DARK,
  isInternalToolUrl,
  toolboxClient,
  toolboxCategoryLabel,
  toolboxItemLabel,
} from '@/lib/toolbox-category'
import { Masthead } from '@/components/layout/masthead'
import { ClientDownloadLinks } from '@/components/toolbox/client-download-links'
import { McpAccessCard } from '@/components/toolbox/mcp-access-card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

interface ToolboxDiscussion {
  id: number
  title: string
  reply_count: number
  last_activity_at: string | null
}

interface ToolboxDetail {
  item: {
    id: number
    slug: string
    name: string
    url: string
    github_download_url?: string | null
    category: string
    summary: string
    caveat: string
    tags: string | null
    used_count: number
    used_by_me: boolean
  }
  discussions: ToolboxDiscussion[]
  users: { username: string; display_name: string | null; avatar_url: string | null }[]
  related: { slug: string; name: string; summary: string }[]
}



export const Route = createFileRoute('/toolbox/$slug')({
  component: ToolboxItemPage,
})

function ToolboxItemPage() {
  const { slug } = Route.useParams()
  const lang = useLang()
  const en = lang === 'en'
  const qc = useQueryClient()
  const navigate = useNavigate()
  const token = useAuthStore((state) => state.token)
  const [body, setBody] = useState('')

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['toolbox', 'item', slug],
    queryFn: async () => (await api.get<ToolboxDetail>(`/toolbox/${slug}`)).data,
    staleTime: 60_000,
  })

  const useMut = useMutation({
    mutationFn: async (id: number) =>
      (await api.post<{ used_count: number; already: boolean }>(`/toolbox/items/${id}/used`)).data,
    onSuccess: (res) => {
      if (res.already) toast('这条已经记过了')
      else toast('记下了，谢谢')
      void qc.invalidateQueries({ queryKey: ['toolbox'] })
    },
    onError: () => toast.error('没能记上，过会儿再试'),
  })

  const postMut = useMutation({
    mutationFn: async () => {
      const item = data?.item
      if (!item) throw new Error('missing item')
      return (
        await api.post<{ id: number }>('/forum/topics', {
          // 标题由工具名带上：从工具页发出去的帖子，在版块里也要认得出出处。
          title: `关于「${item.name}」`,
          body: body.trim(),
          toolbox_item_id: item.id,
        })
      ).data
    },
    onSuccess: (topic) => {
      setBody('')
      void qc.invalidateQueries({ queryKey: ['toolbox'] })
      toast.success('发出去了')
      void navigate({ to: '/forum/$topicId', params: { topicId: String(topic.id) } })
    },
    onError: (err) => toast.error(extractError(err, '没发出去，过会儿再试')),
  })

  if (isLoading) {
    return (
      <div className="w-full max-w-3xl" role="status" aria-busy="true" aria-label="工具条目加载中">
        <div className="rounded-2xl border border-black/[0.06] bg-white p-5">
          <span className="skeleton-shimmer block h-3 w-24 rounded" />
          <span className="skeleton-shimmer mt-3 block h-7 w-2/3 rounded" />
          <span className="skeleton-shimmer mt-3 block h-3 w-full rounded" />
          <span className="skeleton-shimmer mt-2 block h-3 w-4/5 rounded" />
        </div>
        <div className="sheet mt-4 space-y-3">
          <span className="skeleton-shimmer block h-5 w-28 rounded-full" />
          <span className="skeleton-shimmer block h-3 w-full rounded" />
          <span className="skeleton-shimmer block h-3 w-11/12 rounded" />
          <span className="skeleton-shimmer block h-24 w-full rounded-xl" />
        </div>
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="space-y-4 py-20 text-center">
        <p className="text-sm text-muted-foreground">
          {en ? 'This entry is gone or was taken down.' : '这一条不在了，或者已经下架。'}
        </p>
        <div className="flex items-center justify-center gap-3 text-sm">
          <button type="button" className="underline underline-offset-4" onClick={() => void refetch()}>
            {en ? 'Try again' : '再试一次'}
          </button>
          <Link to="/toolbox" className="underline underline-offset-4">
            {en ? 'Back to the toolbox' : '回工具库'}
          </Link>
        </div>
      </div>
    )
  }

  const item = data.item
  // 老接口没有 related / users 时也能开：少一块，不是白屏。
  const discussions = data.discussions ?? []
  const users = data.users ?? []
  const related = data.related ?? []
  const client = toolboxClient(item.slug)
  const isOfficial = Boolean(client)
  const categoryLabel = isOfficial
    ? toolboxItemLabel(item.slug, item.category, en)
    : toolboxCategoryLabel(item.category, en)
  const zhCategoryLabel = toolboxCategoryLabel(item.category)
  const tags = (item.tags ?? '')
    .split(',')
    .filter((tag) => tag && tag !== categoryLabel && tag !== zhCategoryLabel)

  return (
    <div className="toolbox-detail-page w-full max-w-3xl">
      <Masthead
        title={item.name}
        note={item.summary}
        back={
          <Link to="/toolbox" className="masthead-back">
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            {en ? 'Toolbox' : '回工具库'}
          </Link>
        }
        actions={
          client?.platform === 'MCP' ? (
            <Button asChild size="sm">
              <a href="#mcp-access">
                {en ? 'Connection guide' : '看接入配置'}
                <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </a>
            </Button>
          ) : client && item.github_download_url ? (
            <ClientDownloadLinks slug={item.slug} officialUrl={item.url} githubUrl={item.github_download_url} />
          ) : isInternalToolUrl(item.url) ? (
            <Button asChild size="sm">
              <Link to={item.url as never}>
                {item.slug === 'tixing'
                  ? en
                    ? 'Start practising'
                    : '开始刷题'
                  : item.slug === 'academic'
                    ? en
                      ? 'Open the academic assistant'
                      : '打开奶龙的助手'
                    : en
                      ? 'Open it'
                      : '打开它'}
                <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : (
            <Button asChild size="sm">
              <a href={item.url} target="_blank" rel="nofollow ugc noopener noreferrer">
                {en ? 'Open it' : '去用它'}
                <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </a>
            </Button>
          )
        }
      >
        {/* 标题板下那条 44px 短线，颜色跟类别走：从列表点进来，颜色不断。 */}
        <span
          aria-hidden
          className={`mt-4 hidden h-[3px] w-11 rounded-full sm:block ${
            isOfficial
              ? TOOLBOX_OFFICIAL_RULE_ON_DARK
              : (TOOLBOX_CATEGORY_RULE_ON_DARK[item.category] ?? 'bg-emerald-400/70')
          }`}
        />
      </Masthead>

      <section className="sheet">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[11px] text-muted-foreground">
          <span
            className={`rounded-full border px-2 py-0.5 ${
              isOfficial
                ? TOOLBOX_OFFICIAL_CHIP
                : (TOOLBOX_CATEGORY_CHIP[item.category] ??
                  'border-emerald-700/25 bg-emerald-700/10 text-emerald-900')
            }`}
          >
            {categoryLabel ?? '其他'}
          </span>
          {tags.map((tag) => (
            <span key={tag} className="rounded-full bg-emerald-700/5 px-2 py-0.5 text-emerald-900/70">
              {tag}
            </span>
          ))}
          <span className="text-muted-foreground/50">·</span>
          <span>
            {item.used_count > 0
              ? en
                ? `${item.used_count} used it`
                : `${item.used_count} 人用过`
              : en
                ? 'nobody logged it yet'
                : '还没人记下用过'}
          </span>
          <button
            type="button"
            disabled={item.used_by_me || useMut.isPending}
            onClick={() => useMut.mutate(item.id)}
            className={
              item.used_by_me
                ? 'inline-flex items-center gap-1 rounded-full border border-emerald-700/30 bg-emerald-700/5 px-2.5 py-0.5 text-emerald-900/70'
                : 'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 hover:border-emerald-700/40 hover:text-emerald-900'
            }
          >
            {useMut.isPending ? (
              <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : item.used_by_me ? (
              <Check className="h-3 w-3" aria-hidden="true" />
            ) : null}
            {useMut.isPending
              ? en
                ? 'saving…'
                : '记下中…'
              : item.used_by_me
                ? en
                  ? 'logged'
                  : '已记下'
                : en
                  ? 'I used it'
                  : '我用了'}
          </button>
        </div>

        <div
          className={
            client
              ? 'mt-5 border-l-2 border-emerald-700/45 pl-4'
              : 'mt-5 border-l-2 border-amber-600/50 pl-4'
          }
        >
          <p
            className={
              client
                ? 'text-[11px] font-medium uppercase tracking-wide text-emerald-900/60'
                : 'text-[11px] font-medium uppercase tracking-wide text-amber-900/60'
            }
          >
            {client?.platform === 'MCP'
              ? en
                ? 'Connection'
                : '接入方式'
              : client
                ? en
                  ? 'Installation'
                  : '安装要求'
                : en
                  ? 'Cost'
                  : '代价'}
          </p>
          <p
            className={
              client
                ? 'mt-1 text-sm leading-relaxed text-emerald-950/80'
                : 'mt-1 text-sm leading-relaxed text-amber-950/80'
            }
          >
            {item.caveat}
          </p>
          {client?.platform === 'MCP' ? (
            <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-foreground/80">
              <li>
                <Link to="/me" search={{ tab: 'settings', section: 'ai' }} className="underline underline-offset-4">
                  {en ? 'Create a personal token' : '创建个人 Token'}
                </Link>
                {en
                  ? ' with the scopes you need. It is shown once; copy it then.'
                  : '，按用途勾选检索、投稿或论坛权限。明文只出现一次，当场复制。'}
              </li>
              <li>
                {en
                  ? 'For a remote client, use the endpoint below. For stdio, download rubbish-mcp.py and put its absolute path in the config.'
                  : '远程客户端直接用下面的地址；本地 stdio 先下载 rubbish-mcp.py，再把绝对路径填进配置。'}
              </li>
              <li>
                {en ? 'The CLI and MCP share one token. If you already use the ' : 'MCP 与 CLI 共用一枚 Token；如果你已经在用 '}
                <Link to="/toolbox/$slug" params={{ slug: 'rubbish-cli' }} className="underline underline-offset-4">
                  {en ? 'CLI' : '命令行'}
                </Link>
                {en ? ', no second account is needed.' : '，不需要再开一套账号。'}
              </li>
            </ol>
          ) : client?.platform === 'CLI' ? (
            <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-foreground/80">
              <li>{en ? 'With Python 3.10 or later, open a terminal in your download folder and run ' : '安装 Python 3.10 或更高版本，在下载目录打开终端，运行 '}
                <code>python {item.url.split('/').pop()} --help</code>。
              </li>
              <li><Link to="/me" search={{ tab: 'settings', section: 'ai' }} className="underline underline-offset-4">{en ? 'Create a personal token' : '创建个人 Token'}</Link>
                {en ? ' and set RUBBISH_API_TOKEN in your environment.' : '，按需勾选投稿或论坛权限，并将 Token 放入环境变量 RUBBISH_API_TOKEN。'}
              </li>
              <li><a href="https://github.com/badhope/rubbish/tree/cli-v0.1.0/tools/rubbish-cli" className="underline underline-offset-4">{en ? 'Author guide and command examples' : '查看不同作品的投稿示例与命令说明'}</a></li>
            </ol>
          ) : client?.platform === 'Windows' ? (
            <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-foreground/80">
              <li>{en ? 'Download set.exe and double-click it. The installer can also upgrade version 0.1.0 for your Windows account.' : '点击「官网下载 set.exe」，双击后按向导安装。已经装过 0.1.0 的用户可以直接升级。'}</li>
              <li>{en ? 'Launch Rubbish from Start. Sign in with your website account to open your booklists, submissions and reviews.' : '在开始菜单打开 Rubbish，用网站账号登录，即可访问云书单、投稿和审稿任务。'}</li>
              <li>{en ? 'If installation fails, open the log from the installer or find Rubbish-Setup logs in %TEMP%.' : '安装失败时，可在向导中打开日志，或在 %TEMP% 中查找以 Rubbish-Setup 开头的日志。'}</li>
            </ol>
          ) : client?.platform === 'Android' ? (
            <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-foreground/80">
              <li>下载 APK；浏览器提示「未知来源」时，只允许这一次。</li>
              <li>安装后用网站账号登录：书架、投稿、审稿都在同一个账号下。</li>
              <li>从 0.2.0 升上来可以直接覆盖，不用先卸载，本地数据会保留。</li>
            </ol>
          ) : null}
        </div>
      </section>

      {client && (client.platform === 'MCP' || client.platform === 'CLI') ? (
        <div id="mcp-access" className="scroll-mt-24">
          <McpAccessCard compact={client.platform === 'CLI'} />
        </div>
      ) : null}

      {users.length ? (
        <section className="sheet">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {en ? 'Who is using it' : '谁在用它'}
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
            {users.map((u) => (
              <li key={u.username}>
                <Link
                  to="/u/$username"
                  params={{ username: u.username }}
                  className="group inline-flex items-center gap-2 text-sm text-foreground/80 hover:text-primary"
                >
                  <Avatar className="size-6">
                    {u.avatar_url ? (
                      <AvatarImage src={mediaThumb(u.avatar_url, 48)} alt="" />
                    ) : null}
                    <AvatarFallback className="text-[10px]">
                      {(u.display_name || u.username).slice(0, 1)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="group-hover:underline">{u.display_name || u.username}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="sheet">
        <p className="flex items-center gap-2 text-sm font-medium">
          <MessageSquare className="h-4 w-4 text-emerald-800" />
          {en ? 'Talk about it' : '在这条下面说两句'}
          {discussions.length ? (
            <span className="text-xs font-normal text-muted-foreground">{discussions.length} 帖</span>
          ) : null}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {en
            ? 'How it actually went, where it got stuck, what you use instead. Threads land in “Resources & tools”.'
            : '实际用起来怎么样、卡在哪一步、你换了什么替代——写在这里，帖子会落到「资源与工具」。'}
        </p>

        {discussions.length ? (
          <ul className="mt-3 divide-y border-t">
            {discussions.map((d) => (
              <li key={d.id} className="flex items-baseline justify-between gap-3 py-2.5">
                <Link
                  to="/forum/$topicId"
                  params={{ topicId: String(d.id) }}
                  className="min-w-0 flex-1 truncate text-sm text-foreground/85 underline-offset-4 hover:text-emerald-800 hover:underline"
                >
                  {d.title}
                </Link>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {en
                    ? `${d.reply_count} ${d.reply_count === 1 ? 'reply' : 'replies'}`
                    : `${d.reply_count} 回复`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
            {en ? 'No one has spoken here yet. You can be the first.' : '还没人在这条下面说过话。第一句可以是你。'}
          </p>
        )}

        {token ? (
          <div className="mt-4">
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-label={en ? 'Talk about this tool' : '在这条工具下面说两句'}
              placeholder={
                en
                  ? 'One concrete thing: what worked, what did not.'
                  : '说一件具体的事：哪一步好用，哪一步卡住了。'
              }
              className="min-h-[88px] text-sm"
              maxLength={20000}
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {body.trim().length < 2 ? '至少写两个字' : `标题会写成「关于「${item.name}」」`}
              </span>
              <Button
                size="sm"
                disabled={body.trim().length < 2 || postMut.isPending}
                onClick={() => postMut.mutate()}
              >
                {postMut.isPending ? '发送中…' : '发一句'}
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            <Link
              to="/login"
              search={{ redirect: `/toolbox/${slug}` }}
              className="text-primary underline underline-offset-4"
            >
              {en ? 'Sign in' : '登录'}
            </Link>
            {en ? ' to join the thread.' : '之后就能在这里说话。'}
          </p>
        )}
      </section>

      {related.length && !isOfficial ? (
        <section className="sheet">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {en ? 'Same shelf' : '同类还有'}
          </p>
          <ul className="mt-3 divide-y border-t">
            {related.map((r) => (
              <li key={r.slug} className="py-2.5">
                {r.slug === 'academic' ? (
                  <Link
                    to="/toolbox/academic"
                    className="text-sm font-medium text-foreground/85 underline-offset-4 hover:text-emerald-800 hover:underline"
                  >
                    {r.name}
                  </Link>
                ) : (
                  <Link
                    to="/toolbox/$slug"
                    params={{ slug: r.slug }}
                    className="text-sm font-medium text-foreground/85 underline-offset-4 hover:text-emerald-800 hover:underline"
                  >
                    {r.name}
                  </Link>
                )}
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{r.summary}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
