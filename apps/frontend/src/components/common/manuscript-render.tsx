import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeHighlight from "rehype-highlight";
import {
  markdownSanitizeSchema,
  markdownUrlTransform,
  remarkCjkStrong,
} from "@/components/common/markdown-content";
import { MarkdownPre } from "@/components/common/mermaid-diagram";

function nodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node))
    return nodeText(node.props.children);
  return "";
}

const CAPTION_TEXT = /^(?:图|表|Figure|Fig\.?|Table)[ \t\u3000]*\d+/i;
const KEYWORDS_TEXT = /^(?:关键词|关键字|Keywords?)[ \t]*[:：]/i;

// 图注/表注：整段为一行、且源稿用斜体或粗体标记（`*图 1 …*` / `**表 1 …**`）。
function paragraphClass(children: ReactNode): string | undefined {
  const text = nodeText(children).trim();
  if (KEYWORDS_TEXT.test(text)) return "md-keywords";
  if (!CAPTION_TEXT.test(text)) return undefined;
  const items = Children.toArray(children);
  const only = items.length === 1 ? items[0] : null;
  const emphasized =
    isValidElement(only) && (only.type === "em" || only.type === "strong");
  // 无强调标记时只认「图 1 / 表 1：」这种带全角分隔的独立短行，
  // 避免把「图 1 显示…」这类正文句子误判成图注。
  const labelled =
    /^(?:图|表)[ \t\u3000]*\d+[\u3000.、:：]/.test(text) && text.length <= 90;
  if (!emphasized && !labelled) return undefined;
  return /^(?:表|Table)/i.test(text)
    ? "md-caption md-caption-table"
    : "md-caption md-caption-figure";
}

// 公式/插图原图 404 时，浏览器会把 img 的 alt（整段 LaTeX 回退文本）
// 当正文渲染出来，看起来像"一堆乱码"（生产 /reader/133 实锤）。
// onError 后换成小占位元素：保留 a11y 信息，但不显示 alt 原文。
function ManuscriptImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    if (!zoomOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [zoomOpen]);

  if (failed) {
    return (
      <span
        role="img"
        aria-label={alt || "图示"}
        className="md-img-missing my-5 flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border/70 bg-[repeating-linear-gradient(135deg,transparent_0,transparent_7px,color-mix(in_oklab,var(--color-muted)_35%,transparent)_7px,color-mix(in_oklab,var(--color-muted)_35%,transparent)_8px)] px-4 py-8 text-center"
      >
        <span className="font-mono text-[12px] tracking-[0.18em] text-muted-foreground">
          RUBBISH · FIGURE
        </span>
        <span className="text-xs text-muted-foreground">图示未随稿附上</span>
      </span>
    );
  }
  return (
    <>
      <img
        src={src}
        alt={alt || "作品插图"}
        loading="lazy"
        decoding="async"
        className="md-image-zoom"
        role="button"
        tabIndex={0}
        title="点击查看原图"
        onClick={() => setZoomOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setZoomOpen(true);
          }
        }}
        onError={() => setFailed(true)}
      />
      {zoomOpen
        ? createPortal(
            <div
              className="md-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={alt || "查看大图"}
              onClick={() => setZoomOpen(false)}
            >
              <img
                src={src}
                alt={alt || "作品插图"}
                onClick={(e) => e.stopPropagation()}
              />
              <button
                type="button"
                className="md-lightbox-close"
                onClick={() => setZoomOpen(false)}
              >
                关闭
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

// 中文出版符号在阅读页也要「看得出是什么」：书名号走霞鹜文楷 + 品牌绿，
// 中文引号走霞鹜文楷；与 Word 下载件的 docx_template._add_inline 口径一致。
// 只处理文本节点，KaTeX / 图片等结构化节点原样放行，避免破坏公式。
const CN_INLINE_TOKENS = /(《[^》]{1,80}》|「[^」]{1,80}」|“[^”]{1,80}”)/g;

function decorateInline(nodes: ReactNode): ReactNode {
  return Children.map(nodes, (node) => {
    if (typeof node === "string") {
      const parts = node.split(CN_INLINE_TOKENS);
      if (parts.length === 1) return node;
      return parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith("《")) {
          return (
            <span key={idx} className="md-book-title">
              {part}
            </span>
          );
        }
        if (part.startsWith("「") || part.startsWith("“")) {
          return (
            <span key={idx} className="md-quote-cn">
              {part}
            </span>
          );
        }
        return <Fragment key={idx}>{part}</Fragment>;
      });
    }
    if (isValidElement<{ children?: ReactNode; className?: string }>(node)) {
      const { children, className } = node.props;
      if (children === undefined || children === null) return node;
      if (typeof className === "string" && className.includes("katex"))
        return node;
      return cloneElement(node, undefined, decorateInline(children));
    }
    return node;
  });
}

// 来稿自带的页内目录（`[一、引言](#一引言)`）必须留在当前页跳转。
// 以前这里无差别加 target="_blank"，点目录反而开新标签页；同时标题 id
// 是运行时生成的 `h-<hash>`，需要按“去标点后的标题文字”回查。
function jumpToAnchor(
  event: MouseEvent<HTMLAnchorElement>,
  href: string | undefined,
) {
  if (typeof href !== "string" || !href.startsWith("#")) return;
  const raw = href.slice(1);
  if (!raw) return;
  let fragment = raw;
  try {
    fragment = decodeURIComponent(raw);
  } catch {
    // 保留原样
  }
  const clean = fragment.replace(/^user-content-/, "");
  const key = (value: string | null | undefined) =>
    (value ?? "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
  const wanted = key(clean);
  const all = Array.from(
    document.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6, [id]"),
  );
  const target =
    all.find((el) => el.id === clean || el.id === `user-content-${clean}`) ||
    (wanted
      ? all.find((el) => {
          if (!/^H[1-6]$/.test(el.tagName)) return false;
          const have = key(el.textContent);
          return (
            have === wanted ||
            (have.length > 0 &&
              wanted.length > 0 &&
              (have.includes(wanted) || wanted.includes(have)))
          );
        })
      : undefined) ||
    all.find(
      (el) => el.id.endsWith(`-${clean}`) || el.id.endsWith(`-${wanted}`),
    );
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  window.history.replaceState(null, "", `#${encodeURIComponent(clean)}`);
}

const APPENDIX_TITLE = /^(?:附录|附\s*录|补充材料|Appendix|Supplementary)/i;

function AppendixHeading({
  children,
  ...rest
}: React.HTMLAttributes<HTMLHeadingElement> & { children?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const heading = ref.current;
    if (!heading) return;
    const hiddenNodes: HTMLElement[] = [];
    let cursor = heading.nextElementSibling as HTMLElement | null;
    while (cursor) {
      if (/^H[12]$/.test(cursor.tagName)) break;
      hiddenNodes.push(cursor);
      cursor = cursor.nextElementSibling as HTMLElement | null;
    }
    hiddenNodes.forEach((node) => {
      node.hidden = !open;
      node.classList.add("md-appendix-content");
    });
    return () => {
      hiddenNodes.forEach((node) => {
        node.hidden = false;
        node.classList.remove("md-appendix-content");
      });
    };
  }, [open]);
  return (
    <h2 {...rest} ref={ref} className="md-appendix-heading">
      <button
        type="button"
        className="md-appendix-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{children}</span>
        <span className="md-appendix-toggle-label">{open ? "收起" : "展开"}</span>
      </button>
    </h2>
  );
}

const markdownComponents: Components = {
  a: ({ href, children }) => {
    const hash = typeof href === "string" && href.startsWith("#");
    const external = typeof href === "string" && /^https?:\/\//i.test(href);
    return (
      <a
        href={href}
        onClick={(event) => jumpToAnchor(event, href)}
        {...(hash
          ? {}
          : { target: external ? "_blank" : undefined, rel: external ? "noopener noreferrer nofollow" : undefined })}
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }) =>
    // 空/非字符串 src（例如转换失败的本地绝对路径被清洗成空串）
    // 直接不渲染：浏览器对 src="" 会重新请求整页，且控制台报错。
    typeof src === "string" && src ? (
      <ManuscriptImage src={src} alt={alt ?? ""} />
    ) : null,
  h2: ({ children, node: _node, ...rest }) =>
    APPENDIX_TITLE.test(nodeText(children).trim()) ? (
      <AppendixHeading {...rest}>{children}</AppendixHeading>
    ) : (
      <h2 {...rest}>{children}</h2>
    ),
  p: ({ children }) => (
    <p className={paragraphClass(children)}>{decorateInline(children)}</p>
  ),
  pre: MarkdownPre,
  table: ({ children }) => (
    <div className="md-table-block">
      <div className="md-table-wrap" tabIndex={0}>
        <table>{children}</table>
      </div>
      <span className="md-table-hint" aria-hidden="true">左右滑动查看完整表格</span>
    </div>
  ),
};

export function ManuscriptMarkdown({
  children,
  math = true,
}: {
  children: string;
  math?: boolean;
}) {
  return (
    <ReactMarkdown
      urlTransform={markdownUrlTransform}
      remarkPlugins={
        math
          ? [remarkGfm, remarkCjkStrong, remarkMath]
          : [remarkGfm, remarkCjkStrong]
      }
      rehypePlugins={
        math
          ? [
              rehypeRaw,
              [rehypeSanitize, markdownSanitizeSchema],
              [rehypeKatex, { strict: false }],
              [rehypeHighlight, { plainText: ["mermaid"] }],
            ]
          : [
              rehypeRaw,
              [rehypeSanitize, markdownSanitizeSchema],
              [rehypeHighlight, { plainText: ["mermaid"] }],
            ]
      }
      components={markdownComponents}
    >
      {children}
    </ReactMarkdown>
  );
}
