import { ReadingSheet } from '@/components/catalog/reading-sheet';
import { ListTree } from "lucide-react";
import { headingHash } from "@/components/common/manuscript-text";
import { useLayoutEffect, useRef, useState } from "react";
import { headingInView } from "@/lib/reading-jump";

export const TOC_OPEN_EVENT = "rubbish:open-toc";

export interface TocEntry {
  id: string;
  level: 2 | 3;
  text: string;
}

/**
 * 从渲染后的 article 里采集 h1/h2/h3，跳过参考文献区与空标题；重复标题
 * 追加 `-x` 保证锚点唯一。有些来稿用 H1 分节，这里统一按二级目录项
 * 展示，避免目录整篇为空。参考文献作为最后一个二级条目补进去。
 */
export function collectToc(root: HTMLElement, hasRefs: boolean): TocEntry[] {
  const seen = new Set<string>();
  const entries: TocEntry[] = [];
  root.querySelectorAll<HTMLHeadingElement>("h1, h2, h3").forEach((heading) => {
    if (heading.closest("#refs")) return;
    const text = heading.textContent?.replace(/\s+/g, " ").trim() ?? "";
    // 空标题（只有 ## 或加粗残留）不进目录，也不占用 id。
    if (!text || /^[#*_\s]+$/.test(text)) return;
    // 稿件里自带的“目录/Contents”标题不把自己列进侧边目录。
    if (/^(目录|目次|contents|table of contents)$/i.test(text)) return;
    const base = `h-${headingHash(text)}`;
    let id = base;
    let suffix = 0;
    while (seen.has(id)) {
      suffix += 1;
      id = `${base}-${suffix}`;
    }
    seen.add(id);
    heading.id = id;
    entries.push({
      id,
      level: heading.tagName === "H3" ? 3 : 2,
      text,
    });
  });
  if (hasRefs) entries.push({ id: "refs", level: 2, text: "参考文献" });
  return entries;
}

export function TocDrawer({
  toc,
  open,
  onClose,
  onJump,
}: {
  toc: TocEntry[];
  open: boolean;
  onClose: () => void;
  onJump: (id: string) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    setCurrent(headingInView(toc.map((item) => item.id)));
    const frame = requestAnimationFrame(() =>
      list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [open, toc]);
  return (
    <ReadingSheet open={open} onClose={onClose} title="文章目录">
        <ul ref={list} className="toc-list">
          {toc.map((item) => (
            <li key={item.id}>
              <button
                onClick={() => {
                  onClose();
                  // The sheet gives the page back in this frame; then the page can move.
                  requestAnimationFrame(() => onJump(item.id));
                }}
                data-level={item.level}
                aria-current={item.id === current ? "true" : undefined}
              >
                {item.text}
              </button>
            </li>
          ))}
        </ul>
    </ReadingSheet>
  );
}

export function TocSidebar({
  toc,
  onJump,
}: {
  toc: TocEntry[];
  onJump: (id: string) => void;
}) {
  return (
    <nav
      aria-label="文章目录"
      className="sticky top-0 hidden w-52 shrink-0 lg:mr-6 lg:block"
    >
      <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground">
        <ListTree className="h-3.5 w-3.5" />
        目录
      </p>
      <ul className="mt-2 max-h-[70dvh] space-y-0.5 overflow-y-auto border-l border-border pr-2 text-sm">
        {toc.map((item) => (
          <li key={item.id}>
            <button
              onClick={() => onJump(item.id)}
              className={
                "block w-full truncate rounded px-2 py-1 text-left text-xs transition-colors hover:bg-muted hover:text-primary " +
                (item.level === 3
                  ? "pl-5 text-muted-foreground"
                  : "font-medium")
              }
              title={item.text}
            >
              {item.text}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
