import { useEffect, useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import { requireChiefGuard } from "@/lib/route-guards";
import { auditActionLabel } from "@/lib/audit-labels";
import { usePeriodicOpsReport } from "@/hooks/api/use-modules";
import { ErrorState, Loading } from "@/components/common/state";
import { EChart } from "@/components/charts/echart";
import { buildNarrative } from "@/components/admin/pages/system/ops-report";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { OpsPeriodKind, PeriodicOpsReport } from "@/lib/types";

interface PrintSearch {
  kind?: string;
  anchor?: string;
  auto?: string;
}

function normalizeKind(value: string | undefined): OpsPeriodKind {
  return value === "week" || value === "year" ? value : "month";
}

function fmt(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString("zh-CN");
}

function deltaText(
  row: PeriodicOpsReport["comparison"][string] | undefined,
): string {
  if (!row) return "—";
  if (row.previous === 0 && row.current === 0) return "持平";
  if (row.previous === 0) return "上期无数据";
  if (row.delta === 0) return "持平";
  return `${row.delta > 0 ? "+" : ""}${fmt(row.delta)}${
    row.delta_pct !== null
      ? `（${row.delta_pct > 0 ? "+" : ""}${row.delta_pct}%）`
      : ""
  }`;
}

const METRICS: Array<[string, string]> = [
  ["new_users", "新增成员"],
  ["submissions", "新增投稿"],
  ["resources", "入库作品"],
  ["forum_topics", "新增主题帖"],
  ["forum_replies", "新增回帖"],
  ["comments", "新增评论"],
  ["reports", "新增举报"],
  ["page_views", "页面访问"],
  ["read_work", "阅读作品"],
  ["read_complete", "读到文末"],
  ["searches", "主动搜索"],
  ["submit_start", "开始投稿"],
  ["submit_success", "提交成功"],
  ["moderation_events", "处置事件"],
  ["admin_actions", "后台动作"],
  ["active_admins", "活跃管理员"],
  ["active_moderators", "活跃版主"],
];

const KIND_LABELS: Record<OpsPeriodKind, string> = {
  week: "周报",
  month: "月报",
  year: "年报",
};

export const Route = createFileRoute("/ops-print")({
  validateSearch: (search: Record<string, unknown>): PrintSearch => ({
    kind: typeof search.kind === "string" ? search.kind : undefined,
    anchor: typeof search.anchor === "string" ? search.anchor : undefined,
    auto: typeof search.auto === "string" ? search.auto : undefined,
  }),
  beforeLoad: () => requireChiefGuard(),
  component: OpsPrintPage,
});

function OpsPrintPage() {
  const search = Route.useSearch();
  const kind = normalizeKind(search.kind);
  const anchor = search.anchor ?? "";
  const auto = search.auto === "1";
  const { data, isLoading, isError, refetch } = usePeriodicOpsReport(
    kind,
    anchor || defaultAnchor(kind),
  );
  const printed = useRef(false);

  useEffect(() => {
    if (!auto || !data || printed.current) return;
    const timer = window.setTimeout(() => {
      printed.current = true;
      window.print();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [auto, data]);

  useEffect(() => {
    if (data) document.title = `Scientific Intelligence Sec.6 ${KIND_LABELS[kind]} ${data.label}`;
  }, [data, kind]);

  if (isLoading) return <Loading />;
  if (isError || !data) {
    return (
      <div className="mx-auto max-w-xl px-6 py-16">
        <ErrorState
          message="报告加载失败，可返回管理端重试。"
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-foreground">
      <div className="ops-print-toolbar sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-white/95 px-4 py-2.5 backdrop-blur print:hidden">
        <Link
          to="/admin/system"
          search={{ section: "ops" }}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← 返回周期报告
        </Link>
        <Button size="sm" variant="outline" onClick={() => window.print()}>
          <Printer className="mr-1.5 h-4 w-4" />
          打印 / 存 PDF
        </Button>
      </div>

      <article className="ops-print-document mx-auto max-w-[703px] px-6 py-8 print:max-w-none print:px-0 print:py-0">
        <header className="border-b pb-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            科情六处运营报告
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-3">
            <h1 className="text-[28px] font-bold leading-tight">
              {KIND_LABELS[kind]} · {data.label}
            </h1>
            <Badge variant={data.is_partial ? "secondary" : "outline"}>
              {data.is_partial ? "进行中" : "已结束"}
            </Badge>
          </div>
          <p className="mt-2 text-xs leading-6 text-muted-foreground">
            周期 {data.period.start.slice(0, 10)} 至{" "}
            {inclusiveEnd(data.period.end)} · 上一周期{" "}
            {data.previous_period.start.slice(0, 10)} 至{" "}
            {inclusiveEnd(data.previous_period.end)} · 生成于{" "}
            {new Date(data.generated_at).toLocaleString("zh-CN", {
              timeZone: "Asia/Shanghai",
            })}
          </p>
        </header>

        <section className="mt-5 break-inside-avoid">
          <h2 className="text-sm font-semibold">本期摘要</h2>
          <p className="mt-2 text-sm leading-7 text-foreground/85">
            {buildNarrative(data)}
          </p>
        </section>

        <section className="mt-6 break-inside-avoid">
          <h2 className="text-sm font-semibold">核心指标</h2>
          <table className="mt-2 w-full border-collapse text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1.5 pr-2 font-medium">指标</th>
                <th className="py-1.5 pr-2 text-right font-medium">本期</th>
                <th className="py-1.5 pr-2 text-right font-medium">上期</th>
                <th className="py-1.5 text-right font-medium">变化</th>
              </tr>
            </thead>
            <tbody>
              {METRICS.map(([key, label]) => {
                const row = data.comparison[key];
                return (
                  <tr key={key} className="border-b border-muted/60">
                    <td className="py-1.5 pr-2">{label}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">
                      {fmt(row?.current)}
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums text-muted-foreground">
                      {fmt(row?.previous)}
                    </td>
                    <td
                      className={`py-1.5 text-right tabular-nums ${
                        row && row.delta > 0
                          ? "text-emerald-700"
                          : row && row.delta < 0
                            ? "text-rose-700"
                            : "text-muted-foreground"
                      }`}
                    >
                      {deltaText(row)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="mt-6 break-inside-avoid border-t pt-3 text-[10px] leading-5 text-muted-foreground">
          口径：周按周一至周日、月按自然月、年按自然年，统一在 Asia/Shanghai
          时区切分；新增作品按资源入库时间统计，
          新增投稿按首次提交时间统计；“后台动作”来自审计日志，“处置结果”只统计论坛人工核验事件；页面访问与阅读事件来自第一方匿名统计，
          不采集 IP、UA 或账号身份。
        </section>

        <section className="mt-6 grid grid-cols-1 gap-4 break-inside-avoid">
          <div>
            <h2 className="text-sm font-semibold">流量与阅读</h2>
            <EChart
              height={200}
              ariaLabel={`${data.label} 流量与阅读`}
              option={trendOption(data, "traffic")}
            />
          </div>
          <div>
            <h2 className="text-sm font-semibold">社区与内容</h2>
            <EChart
              height={200}
              ariaLabel={`${data.label} 社区与内容`}
              option={trendOption(data, "community")}
            />
          </div>
        </section>

        <section className="mt-6 grid grid-cols-2 gap-6 break-inside-avoid print:grid-cols-1">
          <div>
            <h2 className="text-sm font-semibold">读者漏斗</h2>
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1.5 font-medium">步骤</th>
                  <th className="py-1.5 text-right font-medium">会话</th>
                  <th className="py-1.5 text-right font-medium">事件</th>
                  <th className="py-1.5 text-right font-medium">较上步</th>
                </tr>
              </thead>
              <tbody>
                {data.funnel.map((step, index) => {
                  const previous =
                    index === 0
                      ? null
                      : (data.funnel[index - 1]?.sessions ?? 0);
                  const rate =
                    previous && previous > 0
                      ? Math.round((step.sessions / previous) * 100)
                      : null;
                  return (
                    <tr key={step.key} className="border-b border-muted/60">
                      <td className="py-1.5">{step.label}</td>
                      <td className="py-1.5 text-right tabular-nums">
                        {fmt(step.sessions)}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {fmt(step.total)}
                      </td>
                      <td className="py-1.5 text-right tabular-nums text-muted-foreground">
                        {rate === null ? "—" : `${rate}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div>
            <h2 className="text-sm font-semibold">运营处置</h2>
            <table className="mt-2 w-full border-collapse text-xs">
              <tbody>
                {[
                  ["处置事件", data.totals.moderation_events],
                  ["活跃管理员", data.totals.active_admins],
                  ["活跃版主", data.totals.active_moderators],
                  ["待处理举报", data.backlog.open_reports],
                  ["待人工核验主题", data.backlog.manual_review_topics],
                  ["待看评论", data.backlog.pending_comments],
                  ["在审投稿", data.backlog.pending_submissions],
                ].map(([label, value]) => (
                  <tr key={String(label)} className="border-b border-muted/60">
                    <td className="py-1.5">{label}</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {fmt(Number(value))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-6 grid grid-cols-2 gap-6 break-inside-avoid print:grid-cols-1">
          <div>
            <h2 className="text-sm font-semibold">热门作品</h2>
            {data.top_resources.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                本期没有阅读事件。
              </p>
            ) : (
              <table className="mt-2 w-full border-collapse text-xs">
                <tbody>
                  {data.top_resources.map((item, index) => (
                    <tr
                      key={item.resource_id}
                      className="border-b border-muted/60"
                    >
                      <td className="py-1.5 pr-2">
                        {index + 1}. {item.title}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {fmt(item.reads)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div>
            <h2 className="text-sm font-semibold">热门入口</h2>
            {data.top_pages.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                本期没有页面访问。
              </p>
            ) : (
              <table className="mt-2 w-full border-collapse text-xs">
                <tbody>
                  {data.top_pages.map((item) => (
                    <tr key={item.path} className="border-b border-muted/60">
                      <td className="max-w-[240px] truncate py-1.5 pr-2">
                        {item.path}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {fmt(item.views)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section className="mt-6 grid grid-cols-2 gap-6 break-inside-avoid print:grid-cols-1">
          <div>
            <h2 className="text-sm font-semibold">处置结果</h2>
            <table className="mt-2 w-full border-collapse text-xs">
              <tbody>
                {Object.entries({
                  approve: "通过并公开",
                  reject: "不通过",
                  changes: "要求作者调整",
                  feedback: "规则误判反馈",
                }).map(([key, label]) => (
                  <tr key={key} className="border-b border-muted/60">
                    <td className="py-1.5">{label}</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {fmt(data.moderation_breakdown[key])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h2 className="text-sm font-semibold">后台高频动作</h2>
            {data.top_actions.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                本期没有后台动作。
              </p>
            ) : (
              <table className="mt-2 w-full border-collapse text-xs">
                <tbody>
                  {data.top_actions.map((item) => (
                    <tr key={item.action} className="border-b border-muted/60">
                      <td className="py-1.5 pr-2">
                        {auditActionLabel(item.action)}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {fmt(item.count)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data.top_moderators.length > 0 ? (
              <p className="mt-2 text-[10px] leading-5 text-muted-foreground">
                处置最多：
                {data.top_moderators
                  .slice(0, 3)
                  .map((item) => `${item.name}（${fmt(item.count)} 次）`)
                  .join("、")}
              </p>
            ) : null}
          </div>
        </section>
        <section className="mt-6">
          <h2 className="text-sm font-semibold">
            {data.trend_granularity === "month" ? "逐月明细" : "逐日明细"}
          </h2>
          <table className="mt-2 w-full border-collapse text-[9px] leading-4">
            <thead className="table-header-group">
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1 pr-1 font-medium">日期</th>
                <th className="py-1 pr-1 text-right font-medium">访问</th>
                <th className="py-1 pr-1 text-right font-medium">阅读</th>
                <th className="py-1 pr-1 text-right font-medium">读完</th>
                <th className="py-1 pr-1 text-right font-medium">新增成员</th>
                <th className="py-1 pr-1 text-right font-medium">投稿</th>
                <th className="py-1 pr-1 text-right font-medium">入库</th>
                <th className="py-1 pr-1 text-right font-medium">主题</th>
                <th className="py-1 pr-1 text-right font-medium">回帖</th>
                <th className="py-1 pr-1 text-right font-medium">评论</th>
                <th className="py-1 text-right font-medium">后台</th>
              </tr>
            </thead>
            <tbody>
              {data.trend.map((row) => (
                <tr key={row.date} className="border-b border-muted/40">
                  <td className="py-0 pr-1 tabular-nums">
                    {row.date.slice(5)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.page_views)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.read_work)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.read_complete)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.new_users)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.submissions)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.resources)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.forum_topics)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.forum_replies)}
                  </td>
                  <td className="py-0 pr-1 text-right tabular-nums">
                    {fmt(row.comments)}
                  </td>
                  <td className="py-0 text-right tabular-nums">
                    {fmt(row.admin_actions)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </article>
    </div>
  );
}

function defaultAnchor(kind: OpsPeriodKind): string {
  const today = new Date()
    .toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" })
    .slice(0, 10);
  if (kind === "year") return today.slice(0, 4);
  if (kind === "month") return today.slice(0, 7);
  return today;
}

function inclusiveEnd(iso: string): string {
  const day = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

function trendOption(data: PeriodicOpsReport, mode: "traffic" | "community") {
  const labels = data.trend.map((row) =>
    data.trend_granularity === "month"
      ? `${row.date.slice(5)}月`
      : row.date.slice(5),
  );
  const series =
    mode === "traffic"
      ? [
          { name: "页面访问", data: data.trend.map((row) => row.page_views) },
          { name: "阅读作品", data: data.trend.map((row) => row.read_work) },
          {
            name: "读到文末",
            data: data.trend.map((row) => row.read_complete),
          },
        ]
      : [
          { name: "新增成员", data: data.trend.map((row) => row.new_users) },
          { name: "投稿", data: data.trend.map((row) => row.submissions) },
          { name: "入库作品", data: data.trend.map((row) => row.resources) },
          {
            name: "社区发言",
            data: data.trend.map(
              (row) => row.forum_topics + row.forum_replies + row.comments,
            ),
          },
        ];
  return {
    animation: false,
    grid: { left: 6, right: 10, top: 30, bottom: 6, containLabel: true },
    legend: {
      top: 0,
      left: 0,
      itemWidth: 10,
      itemHeight: 6,
      textStyle: { fontSize: 9, color: "#5c6b64" },
    },
    xAxis: {
      type: "category",
      boundaryGap: mode === "traffic",
      data: labels,
      axisTick: { show: false },
      axisLabel: { color: "#8a9a92", fontSize: 8 },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#edf1ee" } },
      axisLabel: { color: "#8a9a92", fontSize: 9 },
    },
    tooltip: { trigger: "axis", confine: true },
    series: series.map((item) => ({
      ...item,
      type: "line",
      smooth: true,
      symbol: "none",
      lineStyle: { width: 1.5 },
    })),
  };
}
