import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Info,
  KeyRound,
  Loader2,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { usePageMeta } from "@/lib/page-meta";
import { Masthead } from "@/components/layout/masthead";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

interface CatalogParameter {
  name: string;
  type: string;
  required: boolean;
  description: string;
  enum: string[];
}

interface CatalogExample {
  arguments: Record<string, unknown>;
  result: unknown;
  note?: string;
}

interface CatalogTool {
  name: string;
  group: string;
  description: string;
  role: string;
  role_label: string;
  scopes: string[];
  parameters: CatalogParameter[];
  example: CatalogExample | null;
  read_only: boolean;
  tryable: boolean;
}

interface CatalogPrompt {
  name: string;
  title: string;
  description: string;
  arguments: { name: string; description: string; required: boolean }[];
}

interface CatalogResource {
  uriTemplate: string;
  name: string;
  description: string;
  mimeType: string;
}

interface CatalogResponse {
  server_version: string;
  protocol_version: string;
  tools: CatalogTool[];
  prompts: CatalogPrompt[];
  resources: CatalogResource[];
  groups: { key: string; label: string; count: number }[];
  counts: { tools: number; prompts: number; resources: number };
}

interface RunState {
  status: "running" | "ok" | "error";
  value?: unknown;
  message?: string;
  ms?: number;
}

const MCP_CATALOG_META = {
  title: "MCP 工具目录 · 让 AI 接上站内论文与写作",
  description:
    "Rubbish MCP 的公开工具目录：49 个学术检索、阅读、引用、写作、论坛、想法、圆桌与审稿工具，每个都带可复制的 JSON-RPC 请求与真实返回示例；其中 13 个公开只读工具可在页面上用 Token 直接试跑，接客户端前先确认调得通。",
} as const;

export const Route = createFileRoute("/mcp")({
  component: McpCatalogPage,
});

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1">
      <strong className="text-sm font-semibold tabular-nums text-white">
        {value}
      </strong>
      <span className="text-[11px] text-emerald-100/80">{label}</span>
    </span>
  );
}

function CopyButton({
  copyKey,
  text,
  label,
  copied,
  onCopy,
  en,
}: {
  copyKey: string;
  text: string;
  label: string;
  copied: string | null;
  onCopy: (key: string, text: string) => void;
  en: boolean;
}) {
  const done = copied === copyKey;
  return (
    <button
      type="button"
      onClick={() => onCopy(copyKey, text)}
      className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded px-1.5 text-[10.5px] text-muted-foreground transition-colors hover:bg-black/[0.04] hover:text-foreground"
      aria-label={label}
    >
      {done ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {done ? (en ? "Copied" : "已复制") : en ? "Copy" : "复制"}
    </button>
  );
}

function ExamplePanel({
  tool,
  copied,
  onCopy,
  en,
  runState,
  running,
  tokenReady,
  onRun,
}: {
  tool: CatalogTool;
  copied: string | null;
  onCopy: (key: string, text: string) => void;
  en: boolean;
  runState?: RunState;
  running: boolean;
  tokenReady: boolean;
  onRun: (tool: CatalogTool) => void;
}) {
  const [open, setOpen] = useState(false);
  const example = tool.example;
  if (!example) return null;

  const requestText = JSON.stringify(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: tool.name, arguments: example.arguments },
    },
    null,
    2,
  );
  const resultText = JSON.stringify(example.result, null, 2);

  return (
    <details
      className="group/example mt-2 rounded-lg border border-emerald-900/10 bg-emerald-900/[0.025] px-3 py-2"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[11.5px] font-medium text-foreground/75">
        <span className="flex items-center gap-1.5">
          {en ? "Call example" : "调用示例"}
          <span className="rounded bg-emerald-900/[0.07] px-1 py-0.5 text-[9.5px] font-normal text-emerald-900/70">
            JSON-RPC
          </span>
        </span>
        <ChevronDown
          className="h-3.5 w-3.5 transition-transform group-open/example:rotate-180"
          aria-hidden
        />
      </summary>
      {open ? (
        <div className="mt-2 space-y-2.5 duration-200 animate-in fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-muted-foreground">
              <TerminalSquare className="h-3 w-3 shrink-0" aria-hidden />
              <code className="break-all">POST /api/mcp</code>
              <span aria-hidden>·</span>
              <span>{en ? "request" : "请求"}</span>
            </span>
            <CopyButton
              copyKey={`${tool.name}:request`}
              text={requestText}
              label={`${en ? "Copy request for" : "复制请求"} ${tool.name}`}
              copied={copied}
              onCopy={onCopy}
              en={en}
            />
          </div>
          <pre className="max-h-64 max-w-full overflow-auto rounded-md bg-[#0b1b16] p-2.5 text-[10.5px] leading-5 text-emerald-50/90">
            <code>{requestText}</code>
          </pre>

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="min-w-0 text-[10.5px] text-muted-foreground">
              {en
                ? "result · parsed from content[0].text"
                : "返回 · content[0].text 解析后"}
            </span>
            <CopyButton
              copyKey={`${tool.name}:result`}
              text={resultText}
              label={`${en ? "Copy result for" : "复制返回"} ${tool.name}`}
              copied={copied}
              onCopy={onCopy}
              en={en}
            />
          </div>
          <pre className="max-h-64 max-w-full overflow-auto rounded-md border border-black/[0.06] bg-white p-2.5 text-[10.5px] leading-5 text-foreground/85">
            <code>{resultText}</code>
          </pre>

          {example.note ? (
            <p className="flex items-start gap-1.5 text-[10.5px] leading-5 text-muted-foreground">
              <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              {example.note}
            </p>
          ) : null}

          {tool.tryable ? (
            <div className="rounded-md border border-emerald-900/10 bg-white/70 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-8 text-[11px]"
                  disabled={running}
                  onClick={() => onRun(tool)}
                >
                  {running ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                  ) : (
                    <Play className="h-3 w-3" aria-hidden />
                  )}
                  {running
                    ? en
                      ? "Running…"
                      : "试跑中…"
                    : runState?.status === "ok"
                      ? en
                        ? "Run again"
                        : "再跑一次"
                      : en
                        ? "Try this example"
                        : "试跑这个示例"}
                </Button>
                <span className="text-[10px] text-muted-foreground">
                  {tokenReady
                    ? en
                      ? "Read-only · real request · nothing written"
                      : "公开只读 · 真实请求 · 不写入"
                    : en
                      ? "Fill the token above first"
                      : "先在页首填 Token"}
                </span>
              </div>

              {runState?.status === "ok" ? (
                <div className="mt-2 animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none">
                  <p className="text-[10px] text-emerald-800">
                    {en ? "Real response" : "真实返回"}
                    {typeof runState.ms === "number"
                      ? ` · ${runState.ms} ms`
                      : ""}
                  </p>
                  <pre className="mt-1 max-h-64 max-w-full overflow-auto rounded bg-[#f4faf7] p-2 text-[10.5px] leading-5 text-foreground/85">
                    <code>
                      {typeof runState.value === "string"
                        ? runState.value
                        : JSON.stringify(runState.value ?? null, null, 2)}
                    </code>
                  </pre>
                </div>
              ) : null}

              {runState?.status === "error" ? (
                <p
                  role="alert"
                  className="mt-2 break-words rounded bg-rose-50 px-2 py-1.5 text-[10.5px] leading-5 text-rose-800 animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none"
                >
                  {runState.message ||
                    (en ? "The call failed." : "这次调用失败了。")}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="flex items-start gap-1.5 text-[10px] leading-5 text-muted-foreground">
              <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              {en
                ? "Demo identities: write or personal-data tools are not run from this page."
                : "示例使用演示身份；涉及写入或个人数据的工具不在页面代跑。"}
            </p>
          )}
        </div>
      ) : null}
    </details>
  );
}

function ToolCard({
  tool,
  groupLabel,
  copied,
  onCopy,
  en,
  runState,
  running,
  tokenReady,
  onRun,
}: {
  tool: CatalogTool;
  groupLabel: string;
  copied: string | null;
  onCopy: (key: string, text: string) => void;
  en: boolean;
  runState?: RunState;
  running: boolean;
  tokenReady: boolean;
  onRun: (tool: CatalogTool) => void;
}) {
  const required = tool.parameters.filter((item) => item.required).length;
  return (
    <article className="flex min-w-0 animate-in flex-col rounded-xl border border-black/[0.08] bg-white p-4 shadow-[0_1px_2px_rgba(12,40,30,0.04)] duration-300 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <code className="break-all rounded bg-emerald-950/[0.05] px-1.5 py-0.5 text-[12.5px] font-medium text-emerald-950">
              {tool.name}
            </code>
            <button
              type="button"
              onClick={() => onCopy(tool.name, tool.name)}
              className="inline-flex min-h-8 items-center gap-1 rounded px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-black/[0.04] hover:text-foreground"
              aria-label={`复制工具名 ${tool.name}`}
            >
              {copied === tool.name ? (
                <Check className="h-3 w-3" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copied === tool.name ? "已复制" : "复制"}
            </button>
          </div>
          <p className="mt-2 text-[13px] leading-6 text-foreground/85">
            {tool.description}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-emerald-900/15 px-2 py-0.5 text-[10.5px] text-emerald-900">
          {tool.role_label}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
        <span>{groupLabel}</span>
        <span aria-hidden>·</span>
        <span>
          {tool.parameters.length
            ? `${tool.parameters.length} 个参数`
            : "无需参数"}
          {required ? `，${required} 个必填` : ""}
        </span>
        {tool.tryable ? (
          <span className="rounded-full bg-emerald-900/[0.07] px-1.5 py-0.5 text-[10px] text-emerald-900">
            {en ? "Try live" : "可试跑"}
          </span>
        ) : null}
      </div>

      {tool.parameters.length ? (
        <details className="group mt-3 rounded-lg border border-black/[0.06] bg-black/[0.015] px-3 py-2">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[11.5px] font-medium text-foreground/75">
            参数说明
            <ChevronDown
              className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <dl className="mt-2 space-y-2">
            {tool.parameters.map((param) => (
              <div
                key={param.name}
                className="min-w-0 border-t border-black/[0.05] pt-2 first:border-0 first:pt-0"
              >
                <dt className="flex flex-wrap items-center gap-1.5">
                  <code className="break-all text-[11.5px] text-emerald-950">
                    {param.name}
                  </code>
                  <span className="rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                    {param.type}
                  </span>
                  {param.required ? (
                    <span className="text-[10px] text-rose-700">必填</span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground/70">
                      可选
                    </span>
                  )}
                </dt>
                {param.description ? (
                  <dd className="mt-1 text-[11.5px] leading-5 text-muted-foreground">
                    {param.description}
                  </dd>
                ) : null}
                {param.enum.length ? (
                  <dd className="mt-1 break-words text-[10.5px] leading-5 text-muted-foreground/80">
                    可选值：{param.enum.join(" / ")}
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
        </details>
      ) : null}

      <ExamplePanel
        tool={tool}
        copied={copied}
        onCopy={onCopy}
        en={en}
        runState={runState}
        running={running}
        tokenReady={tokenReady}
        onRun={onRun}
      />

      {tool.scopes.length ? (
        <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
          <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden />
          {tool.scopes.map((scope) => (
            <code key={scope} className="rounded bg-muted px-1 py-0.5">
              {scope}
            </code>
          ))}
        </p>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
          <BookOpen className="h-3 w-3" aria-hidden />
          公开内容，无需额外作用域
        </p>
      )}
    </article>
  );
}

function SectionShell({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            {title}
          </h2>
          <p className="mt-1 text-[12px] leading-6 text-muted-foreground">
            {note}
          </p>
        </div>
      </div>
      {children}
    </section>
  );
}

function McpCatalogPage() {
  usePageMeta(MCP_CATALOG_META);
  const lang = useLang();
  const en = lang === "en";
  const [keyword, setKeyword] = useState("");
  const query = useDeferredValue(keyword.trim().toLowerCase());
  const [group, setGroup] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [runToken, setRunToken] = useState("");
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [runningTool, setRunningTool] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["mcp", "catalog"],
    queryFn: async () => (await api.get<CatalogResponse>("/mcp/catalog")).data,
    staleTime: 30 * 60_000,
  });

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(
        () => setCopied((value) => (value === key ? null : value)),
        1600,
      );
    } catch {
      toast.error("复制失败，请手动选中");
    }
  };

  const runExample = async (tool: CatalogTool) => {
    if (runningTool) {
      toast.message(en ? "One call at a time." : "等这次试跑结束再点下一个。");
      return;
    }
    const token = runToken.trim();
    if (!token) {
      toast.error(
        en
          ? "Paste a token in the try bar first."
          : "先在页面的试跑栏里填一枚 Token。",
      );
      document.getElementById("mcp-run-token")?.focus();
      return;
    }
    const example = tool.example;
    if (!example) return;

    const started = performance.now();
    setRunningTool(tool.name);
    setRuns((current) => ({
      ...current,
      [tool.name]: { status: "running" },
    }));
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch("/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: tool.name, arguments: example.arguments },
        }),
        signal: controller.signal,
      });
      let data: unknown = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (response.status === 401) {
        throw new Error(
          en
            ? "Token rejected (401). Create a new one."
            : "Token 被拒绝（401），重新建一枚。",
        );
      }
      if (response.status === 403) {
        throw new Error(en ? "Missing scope (403)." : "缺少作用域（403）。");
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const payload = data as
        | {
            error?: { message?: string };
            result?: { isError?: boolean; content?: { text?: string }[] };
          }
        | null;
      if (payload?.error) {
        throw new Error(payload.error.message || "JSON-RPC error");
      }
      const result = payload?.result;
      if (result?.isError) {
        const detail = result.content?.[0]?.text || "";
        throw new Error(
          detail.slice(0, 320) ||
            (en ? "The tool returned an error." : "工具返回了错误。"),
        );
      }

      const text = result?.content?.[0]?.text;
      let value: unknown = result;
      if (typeof text === "string") {
        try {
          value = JSON.parse(text);
        } catch {
          value = text;
        }
      }
      setRuns((current) => ({
        ...current,
        [tool.name]: {
          status: "ok",
          value,
          ms: Math.round(performance.now() - started),
        },
      }));
    } catch (error) {
      setRuns((current) => ({
        ...current,
        [tool.name]: {
          status: "error",
          message:
            error instanceof DOMException && error.name === "AbortError"
              ? en
                ? "Timed out after 20s."
                : "20 秒内没有响应，检查网络后重试。"
              : error instanceof Error
                ? error.message
                : en
                  ? "The call failed."
                  : "调用失败。",
        },
      }));
    } finally {
      window.clearTimeout(timer);
      setRunningTool(null);
    }
  };

  const tools = useMemo(() => {
    const rows = data?.tools ?? [];
    return rows.filter((tool) => {
      if (group && tool.group !== group) return false;
      if (!query) return true;
      const haystack = [
        tool.name,
        tool.description,
        tool.role_label,
        ...tool.scopes,
      ]
        .concat(
          tool.parameters.map((param) => `${param.name} ${param.description}`),
        )
        .concat(tool.example ? [JSON.stringify(tool.example)] : [])
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [data?.tools, group, query]);

  const groupLabel = (key: string) =>
    data?.groups.find((item) => item.key === key)?.label ?? key;
  const tryableCount = data?.tools.filter((tool) => tool.tryable).length ?? 0;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <Masthead
        title={en ? "MCP tools" : "MCP 工具目录"}
        note={
          en
            ? "What an AI client can do after you connect a token: search, read, cite, write, review and edit. Every tool has a copyable JSON-RPC request and a real return sample, so you can judge the structure before wiring a client."
            : "接上 Token 之后，AI 客户端到底能做什么：检索、阅读、引用、写作、论坛、审稿与编辑。每个工具都能展开一段可复制的 JSON-RPC 请求与返回示例，先看清结构，再决定要不要接。"
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              asChild
              size="sm"
              variant="outline"
              className="min-h-9 bg-white/10 text-emerald-50 hover:bg-white/15 hover:text-white"
            >
              <Link to="/toolbox/$slug" params={{ slug: "rubbish-mcp" }}>
                {en ? "Connection guide" : "接入指南"}
                <ArrowUpRight aria-hidden />
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              className="min-h-9 bg-white text-emerald-950 hover:bg-emerald-50"
            >
              <Link to="/me" search={{ tab: "settings", section: "ai" }}>
                {en ? "Create a token" : "创建 Token"}
              </Link>
            </Button>
          </div>
        }
      >
        {isLoading ? (
          <div className="mt-4 flex min-h-[65px] flex-wrap gap-2 min-[560px]:min-h-0 md:min-h-0" aria-hidden>
            <Skeleton className="h-7 w-24 rounded-full bg-white/15" />
            <Skeleton className="h-7 w-28 rounded-full bg-white/15" />
            <Skeleton className="h-7 w-32 rounded-full bg-white/15" />
          </div>
        ) : data ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <Stat value={data.counts.tools} label={en ? "tools" : "个工具"} />
            <Stat
              value={data.counts.prompts}
              label={en ? "workflows" : "条工作流"}
            />
            <Stat
              value={data.counts.resources}
              label={en ? "resource templates" : "类资源模板"}
            />
            <span className="inline-flex items-center rounded-full border border-white/15 px-3 py-1 text-[11px] text-emerald-100/80">
              server {data.server_version} · protocol {data.protocol_version}
            </span>
          </div>
        ) : null}
      </Masthead>

      <section className="rounded-2xl border border-emerald-900/10 bg-white p-5 text-sm">
        <h2 className="text-base font-semibold text-emerald-950">{en ? "Use AI to read Rubbish: first 5 minutes" : "用 AI 助手读 Rubbish：五分钟上手"}</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-muted-foreground">
          <li>登录后打开「我的 → 设置 → AI 接入」，创建一枚 Token；首次接入建议只勾「只读」。</li>
          <li>在支持 MCP 的 AI 客户端里添加远程服务器 <code className="rounded bg-muted px-1">https://rubbish.argjiemi.cn/api/mcp</code>，请求头带 <code className="rounded bg-muted px-1">Authorization: Bearer rbk_你的令牌</code>。</li>
          <li>先让 AI 调 <code className="rounded bg-muted px-1">search_papers</code> 找站内论文，再用 <code className="rounded bg-muted px-1">get_paper</code> / <code className="rounded bg-muted px-1">get_paper_citation</code> 读摘要与导出引用；社区问题用 <code className="rounded bg-muted px-1">search_forum</code>。</li>
          <li>看完想写：让 AI 用 <code className="rounded bg-muted px-1">preflight_submission</code> 先预检，再用 <code className="rounded bg-muted px-1">submit_paper</code> 提交（必须由你确认，写操作要 <code className="rounded bg-muted px-1">confirm=true</code>）。</li>
          <li>不想装客户端：在「下载与接入」页复制命令即可；本地 stdio 用法见「接入指南」。</li>
        </ol>
      </section>

      <aside className="flex items-start gap-2.5 rounded-xl border border-emerald-900/10 bg-emerald-900/[0.035] px-4 py-3 text-[11.5px] leading-5 text-emerald-950/80">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-800" aria-hidden />
        <p>
          {en
            ? "The directory lists every tool the server ships. A token only gets the subset its scopes and role allow — check tools/list after connecting."
            : "目录列出服务端现有的全部工具；接上 Token 后，客户端实际拿到的只是你的作用域与角色允许的那一部分。以 tools/list 的结果为准。"}
        </p>
      </aside>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-black/[0.06] bg-white px-4 py-2.5 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <TerminalSquare className="h-3.5 w-3.5 text-emerald-800" aria-hidden />
          <code className="text-emerald-950">POST /api/mcp</code>
        </span>
        <span aria-hidden>·</span>
        <code className="break-all">Authorization: Bearer rbk_...</code>
        <span aria-hidden>·</span>
        <span>
          {en
            ? "Examples show tools/call only; a real client runs initialize first."
            : "示例只展示 tools/call；真实客户端会先发 initialize，再按 tools/list 取可用工具。"}
        </span>
        <span className="basis-full text-[10.5px] text-muted-foreground/75">
          {en
            ? "Long bodies and lists are shortened; field names and nesting stay real."
            : "示例里的长正文与列表会节选；字段名与层级保持真实。"}
        </span>
      </div>

      {data?.tools.some((tool) => tool.tryable) ? (
        <div className="rounded-xl border border-emerald-900/10 bg-emerald-50/45 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-emerald-950">
              <KeyRound className="h-3.5 w-3.5 text-emerald-800" aria-hidden />
              {en
                ? `Try a public read-only tool (${tryableCount})`
                : `试跑公开只读工具（${tryableCount}）`}
            </p>
            <span className="text-[10.5px] text-muted-foreground">
              {en
                ? "Token stays on this page; it is not stored."
                : "Token 只留在当前页面，不写入浏览器存储。"}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">
                {en ? "Personal token for trying examples" : "用于试跑的个人 Token"}
              </span>
              <Input
                id="mcp-run-token"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={runToken}
                onChange={(event) => {
                  setRunToken(event.target.value);
                  setRuns({});
                }}
                placeholder="rbk_..."
                className="h-9 font-mono text-xs"
              />
            </label>
            {runToken ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-9 text-[11px]"
                onClick={() => {
                  setRunToken("");
                  setRuns({});
                }}
              >
                {en ? "Clear" : "清除"}
              </Button>
            ) : null}
          </div>
          <p className="mt-2 text-[10.5px] leading-5 text-muted-foreground">
            {en
              ? "Fill it, then open any public read-only tool below and press “Try this example”. Writes are never run from this page."
              : "填好后，展开下面任意“公开只读”工具的示例，点“试跑这个示例”即可真实调用；写操作不会在这个页面执行。"}
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-xl border border-black/[0.07] bg-white p-3">
        <div className="relative w-full min-w-0 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={
              en
                ? "Search a tool, parameter or scope"
                : "搜工具名、参数或作用域"
            }
            className="h-9 pl-8 pr-8 text-sm"
            aria-label={en ? "Search MCP tools" : "搜索 MCP 工具"}
          />
          {keyword ? (
            <button
              type="button"
              onClick={() => setKeyword("")}
              className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground"
              aria-label={en ? "Clear tool search" : "清除工具搜索"}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label={en ? "Tool groups" : "工具分组"}
        >
          <button
            type="button"
            onClick={() => setGroup("")}
            aria-pressed={!group}
            className={`min-h-8 whitespace-nowrap rounded-full border px-2.5 text-[11.5px] transition-colors ${
              !group
                ? "border-emerald-900/30 bg-emerald-900/[0.08] font-medium text-emerald-950"
                : "border-transparent text-muted-foreground hover:border-black/10 hover:text-foreground"
            }`}
          >
            {en ? "All" : "全部"} {data?.counts.tools ?? ""}
          </button>
          {(data?.groups ?? []).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setGroup(item.key)}
              aria-pressed={group === item.key}
              className={`min-h-8 whitespace-nowrap rounded-full border px-2.5 text-[11.5px] transition-colors ${
                group === item.key
                  ? "border-emerald-900/30 bg-emerald-900/[0.08] font-medium text-emerald-950"
                  : "border-transparent text-muted-foreground hover:border-black/10 hover:text-foreground"
              }`}
            >
              {item.label} {item.count}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {en ? "Loading the directory…" : "正在读工具目录…"}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="rounded-xl border border-black/[0.06] bg-white p-4"
              >
                <Skeleton className="h-4 w-36" />
                <Skeleton className="mt-3 h-3 w-full" />
                <Skeleton className="mt-2 h-3 w-4/5" />
                <Skeleton className="mt-3 h-8 w-full" />
              </div>
            ))}
          </div>
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-5 text-sm">
          <p className="font-medium text-rose-900">
            {en ? "The directory did not load" : "工具目录没加载出来"}
          </p>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {en
              ? "The protocol endpoint may still work; retry the catalog request."
              : "协议端点可能仍然可用；重试一次目录请求。"}
          </p>
          <Button
            size="sm"
            variant="outline"
            className="mt-3"
            onClick={() => void refetch()}
          >
            {en ? "Retry" : "重试"}
          </Button>
        </div>
      ) : (
        <>
          <SectionShell
            id="tools"
            title={en ? "Tools" : "工具"}
            note={
              query || group
                ? `${tools.length} / ${data?.counts.tools ?? 0} 个工具`
                : en
                  ? "Grouped by what you are trying to do, not by protocol order."
                  : "按“你要做什么”分组，不按协议里的注册顺序。"
            }
          >
            {tools.length ? (
              <div className="grid items-start gap-3 lg:grid-cols-2">
                {tools.map((tool) => (
                  <ToolCard
                    key={tool.name}
                    tool={tool}
                    groupLabel={groupLabel(tool.group)}
                    copied={copied}
                    onCopy={(key, text) => void copy(key, text)}
                    en={en}
                    runState={runs[tool.name]}
                    running={runningTool === tool.name}
                    tokenReady={Boolean(runToken.trim())}
                    onRun={(item) => void runExample(item)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                {en
                  ? "No tool matches this filter."
                  : "没有匹配这个筛选的工具。"}
              </div>
            )}
          </SectionShell>

          <SectionShell
            id="prompts"
            title={en ? "Workflows" : "工作流"}
            note={
              en
                ? "Prompts give the client a repeatable order: what to read first, what evidence to keep, where a human must confirm."
                : "Prompt 给客户端一条可重复的顺序：先读什么、保留哪些证据、哪一步必须停下来让人确认。"
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {(data?.prompts ?? []).map((prompt) => (
                <article
                  key={prompt.name}
                  className="rounded-xl border border-black/[0.08] bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold">{prompt.title}</h3>
                      <code className="mt-1 inline-block break-all text-[10.5px] text-muted-foreground">
                        {prompt.name}
                      </code>
                    </div>
                    <Sparkles
                      className="h-4 w-4 shrink-0 text-emerald-700/70"
                      aria-hidden
                    />
                  </div>
                  <p className="mt-2 text-[12px] leading-6 text-foreground/80">
                    {prompt.description}
                  </p>
                  <p className="mt-3 flex flex-wrap gap-1.5 text-[10.5px] text-muted-foreground">
                    {prompt.arguments.map((arg) => (
                      <span
                        key={arg.name}
                        className="rounded bg-muted px-1.5 py-0.5"
                      >
                        {arg.name}
                        {arg.required ? " *" : ""}
                      </span>
                    ))}
                  </p>
                </article>
              ))}
            </div>
          </SectionShell>

          <SectionShell
            id="resources"
            title={en ? "Resources" : "资源"}
            note={
              en
                ? "Stable URIs a client can read without calling a tool. Private resources still need a token scope."
                : "客户端可以直接读取的稳定 URI；个人资源仍要 Token 作用域。"
            }
          >
            <div className="divide-y rounded-xl border border-black/[0.08] bg-white">
              {(data?.resources ?? []).map((resource) => (
                <div
                  key={resource.uriTemplate}
                  className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0">
                    <code className="break-all text-[11.5px] text-emerald-900">
                      {resource.uriTemplate}
                    </code>
                    <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">
                      {resource.description}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10.5px] text-muted-foreground">
                    {resource.mimeType}
                  </span>
                </div>
              ))}
            </div>
          </SectionShell>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed px-4 py-3 text-[11.5px] text-muted-foreground">
            <TerminalSquare className="h-4 w-4 text-emerald-800" aria-hidden />
            {en ? "Prefer the command line? " : "更想用命令行？"}
            <Link
              to="/toolbox/$slug"
              params={{ slug: "rubbish-cli" }}
              className="underline underline-offset-4 hover:text-foreground"
            >
              Rubbish CLI
            </Link>
            <span aria-hidden>·</span>
            <Link
              to="/toolbox/$slug"
              params={{ slug: "rubbish-mcp" }}
              className="underline underline-offset-4 hover:text-foreground"
            >
              {en ? "MCP connection guide" : "MCP 接入指南"}
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
