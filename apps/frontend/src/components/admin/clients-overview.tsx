import { useQuery } from '@tanstack/react-query'
import { BarChart3, KeyRound, Plug, RefreshCw } from 'lucide-react'

import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/hooks/use-auth'

type ClientsOverview = {
  tokens: {
    total: number
    active: number
    used: number
    owners: number
    requests_total: number
    revoked: number
    expired: number
  }
  mcp: {
    tools: number
    prompts: number
    resources: number
    groups: { key: string; label: string; count: number }[]
  }
  top_tokens: {
    id: number
    name: string
    prefix?: string
    owner: string
    request_count: number
    last_used_at?: string | null
    status: string
  }[]
  clients: { key: string; name: string; status: string; note: string }[]
}

function fmt(value: number | null | undefined) {
  return (value ?? 0).toLocaleString('zh-CN')
}

/** 后台恢复「客户端与接入」数据：用户令牌调用与各端在线状态，不显示令牌明文。 */
export function AdminClientsOverview() {
  const { isAdmin } = useAuth()
  const { data, isLoading, isError, refetch } = useQuery<ClientsOverview>({
    queryKey: ['admin', 'clients-overview'],
    queryFn: async () => (await api.get('/admin/clients/overview')).data as ClientsOverview,
    // 该端点只给平台管理员；主编打开总览时不发请求，避免先请求再弹 403。
    enabled: isAdmin,
    staleTime: 60_000,
  })
  if (!isAdmin) return null

  if (isError) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Plug className="h-4 w-4 text-primary" />
            客户端与接入
          </CardTitle>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            重试
          </Button>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">客户端与令牌数据读取失败，稍后重试即可。</p>
        </CardContent>
      </Card>
    )
  }

  const tokens = data?.tokens
  const stats = [
    { label: 'MCP 工具', value: isLoading ? '—' : fmt(data?.mcp.tools), icon: Plug },
    {
      label: '提示词 / 资源',
      value: isLoading ? '—' : `${fmt(data?.mcp.prompts)} / ${fmt(data?.mcp.resources)}`,
      icon: BarChart3,
    },
    {
      label: '有效令牌 / 总数',
      value: isLoading ? '—' : `${fmt(tokens?.active)} / ${fmt(tokens?.total)}`,
      icon: KeyRound,
    },
    { label: '累计调用', value: isLoading ? '—' : fmt(tokens?.requests_total), icon: BarChart3 },
    {
      label: '调用用户',
      value: isLoading ? '—' : `${fmt(tokens?.owners)} 人`,
      icon: KeyRound,
      sub: isLoading ? '' : `已使用令牌 ${fmt(tokens?.used)} 个`,
    },
  ]

  return (
    <section className="space-y-4" aria-label="客户端与接入">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-medium">
          <Plug className="h-5 w-5 text-primary" />
          客户端与接入
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          用户通过 MCP、CLI、Windows 桌面版与 Android 客户端访问站内数据时使用的令牌与累计调用；不展示令牌明文。
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {stats.map(({ label, value, icon: Icon, sub }) => (
          <Card key={label}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{label}</p>
                <Icon className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
              {sub ? <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p> : null}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">调用最多的令牌</CardTitle>
          <p className="text-[11px] text-muted-foreground">
            按调用次数排序，用于查看哪些用户的客户端正在访问数据。
          </p>
        </CardHeader>
        <CardContent className="pt-1">
          {(data?.top_tokens ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">还没有令牌调用记录。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="py-2 pr-3 font-normal">用户</th>
                    <th className="py-2 pr-3 font-normal">令牌</th>
                    <th className="py-2 pr-3 font-normal">调用次数</th>
                    <th className="py-2 pr-3 font-normal">最近使用</th>
                    <th className="py-2 font-normal">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.top_tokens ?? []).slice(0, 10).map((token) => (
                    <tr key={token.id} className="border-b last:border-0">
                      <td className="py-2 pr-3 font-medium">{token.owner}</td>
                      <td className="py-2 pr-3">
                        <span>{token.name}</span>
                        {token.prefix ? (
                          <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">{token.prefix}…</span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{fmt(token.request_count)}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{token.last_used_at?.slice(0, 10) || '—'}</td>
                      <td className="py-2">
                        <Badge variant={token.status === 'active' ? 'secondary' : 'outline'}>
                          {token.status === 'active' ? '有效' : token.status === 'revoked' ? '已吊销' : token.status === 'expired' ? '已过期' : token.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">MCP 工具分组</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5 pt-1">
            {(data?.mcp.groups ?? []).map((group) => (
              <span key={group.key} className="rounded-full border bg-muted/30 px-2.5 py-1 text-[11px]">
                {group.label} <span className="tabular-nums text-muted-foreground">{group.count}</span>
              </span>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">接入端状态</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 pt-1">
            {(data?.clients ?? []).map((client) => (
              <div key={client.key} className="flex items-start gap-2 text-xs">
                <Badge variant={client.status === 'online' ? 'secondary' : 'outline'} className="shrink-0">
                  {client.status === 'online' ? '在线' : client.status}
                </Badge>
                <div className="min-w-0">
                  <span className="font-medium">{client.name}</span>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">{client.note}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
