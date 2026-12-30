import { ManuscriptMarkdown } from "@/components/common/manuscript-render";

export function referenceEntries(refs: string): string[] {
  const body = refs
    .replace(/^#{1,6}[ \t]*参考文献[^\n]*\n?/i, "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!body) return [];
  // 有的来稿把全部文献压成一段（`[1] … [2] …`），有的每条之间只空
  // 一两个空格。先按“空白 + [数字] + 空白 + 文献正文”补换行，再按
  // 行首编号切条；[J]/[M]/[EB/OL] 这类文献类型标记不含数字，不受影响。
  const normalized = body.replace(
    /[ \t]+(?=\[\d{1,3}\][ \t]+[A-Za-z\u4e00-\u9fff])/g,
    "\n",
  );
  return normalized
    .split(/\n+(?=[ \t]*\[\d+\])/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** 把 [1,3-5] 这样的引用标记展开成有效文献编号；范围最多展开 10 条，避免异常标记撑爆浮层。 */
function citationNumbers(raw: string, refCount: number): number[] {
  const numbers = new Set<number>();
  for (const token of raw.split(",")) {
    const range = token.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (end >= start && end - start <= 10) {
        for (let n = start; n <= end; n += 1) if (n >= 1 && n <= refCount) numbers.add(n);
      }
      continue;
    }
    const n = Number(token.trim());
    if (Number.isInteger(n) && n >= 1 && n <= refCount) numbers.add(n);
  }
  return [...numbers].sort((a, b) => a - b);
}

/** 把正文里的 [1] / [1,3] 文献标记变成可点击跳转，并给参考文献逐条加锚点。
 * 只处理纯文本节点，跳过链接、代码、公式和参考文献区，避免重复包裹。
 */
export function enhanceCitations(
  root: HTMLElement,
  refCount: number,
  openRefs: (targetId: string) => void,
) {
  const section = root.querySelector<HTMLElement>("#refs .refs-body");
  if (!section) return;
  const entries = Array.from(section.querySelectorAll<HTMLElement>("p, li"));
  entries.forEach((entry, index) => {
    const label = entry.textContent?.match(/^\s*\[(\d+)\]/)?.[1];
    entry.id = `ref-${label ?? index + 1}`;
    entry.classList.add("md-ref-entry");
  });

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const referenced = new Set<number>();
  nodes.forEach((node) => {
    const value = node.nodeValue ?? "";
    if (!/\[\d/.test(value) || !node.parentElement) return;
    if (
      node.parentElement.closest(
        "a, code, pre, .katex, #refs, script, style, button, input, textarea",
      )
    )
      return;
    const re =
      /\[(\d+(?:\s*[-,–]\s*\d+)?(?:\s*,\s*\d+(?:\s*[-,–]\s*\d+)?)*)\]/g;
    const fragment = document.createDocumentFragment();
    let last = 0;
    let matched = false;
    for (const match of value.matchAll(re)) {
      const numbers = citationNumbers(match[1], refCount);
      const first = numbers[0] ?? 0;
      if (first < 1) continue;
      matched = true;
      numbers.forEach((n) => referenced.add(n));
      fragment.append(value.slice(last, match.index));
      const anchor = document.createElement("a");
      anchor.href = `#ref-${first}`;
      anchor.className = "md-cite";
      anchor.dataset.cite = "1";
      anchor.dataset.cites = numbers.join(",");
      anchor.dataset.citeNum = String(first);
      anchor.textContent = match[0];
      anchor.addEventListener("click", (event) => {
        event.preventDefault();
        openRefs(`ref-${first}`);
      });
      fragment.append(anchor);
      last = (match.index ?? 0) + match[0].length;
    }
    if (!matched) return;
    fragment.append(value.slice(last));
    node.parentElement?.replaceChild(fragment, node);
  });
  // D2：参考文献条目末尾提供“回到引用处”，只对正文真正引用到的编号生成。
  referenced.forEach((n) => {
    const entry = root.querySelector<HTMLElement>(`#ref-${n}`);
    if (!entry || entry.querySelector('.md-ref-back')) return;
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'md-ref-back';
    back.dataset.refBack = String(n);
    back.textContent = '↩ 回到引用';
    entry.appendChild(document.createTextNode(' '));
    entry.appendChild(back);
  });
}

/**
 * 文献引用悬浮预览：鼠标悬停或键盘聚焦 [1] 时，在附近显示对应参考文献条目。
 * 对应 Distill 的 hover-box 阅读模式：不打断正文，也不改变点击跳转行为。
 * 返回清理函数，交给 ManuscriptView 的 effect 在重渲染或卸载时调用。
 */
export function attachCitationPreviews(root: HTMLElement): () => void {
  if (typeof document === "undefined") return () => {};
  const tip = document.createElement("div");
  tip.id = "md-cite-popover";
  tip.className = "md-cite-popover";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.appendChild(tip);
  let hideTimer: number | undefined;
  let active: HTMLElement | null = null;

  const cancelHide = () => {
    if (hideTimer !== undefined) {
      window.clearTimeout(hideTimer);
      hideTimer = undefined;
    }
  };
  const hide = () => {
    cancelHide();
    active?.removeAttribute("aria-describedby");
    active = null;
    tip.classList.remove("is-open");
    tip.hidden = true;
    tip.replaceChildren();
  };
  const scheduleHide = () => {
    cancelHide();
    hideTimer = window.setTimeout(hide, 140);
  };
  const findCite = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>(".md-cite") : null;

  const fill = (anchor: HTMLElement) => {
    const nums = (anchor.dataset.cites ?? "")
      .split(",")
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 1);
    const entries = nums
      .map((n) => ({
        n,
        text: (document.getElementById(`ref-${n}`)?.textContent ?? "")
          .replace(/^\s*\[\d+\]\s*/, "")
          .trim(),
      }))
      .filter((entry) => entry.text);
    if (!entries.length) return false;
    tip.replaceChildren();
    const head = document.createElement("div");
    head.className = "md-cite-popover__head";
    head.textContent = nums.length > 1 ? "参考文献" : `参考文献 [${nums[0]}]`;
    tip.appendChild(head);
    for (const entry of entries.slice(0, 4)) {
      const row = document.createElement("p");
      row.className = "md-cite-popover__entry";
      row.textContent = entries.length > 1 ? `[${entry.n}] ${entry.text}` : entry.text;
      tip.appendChild(row);
    }
    if (entries.length > 4) {
      const more = document.createElement("p");
      more.className = "md-cite-popover__more";
      more.textContent = `另有 ${entries.length - 4} 条`;
      tip.appendChild(more);
    }
    return true;
  };

  const show = (anchor: HTMLElement) => {
    cancelHide();
    if (!fill(anchor)) return;
    active = anchor;
    anchor.setAttribute("aria-describedby", tip.id);
    tip.hidden = false;
    tip.classList.add("is-open");
    const rect = anchor.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const gap = 10;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let top = rect.bottom + gap;
    if (top + tipRect.height > viewportH - 8) top = rect.top - tipRect.height - gap;
    top = Math.max(8, Math.min(top, viewportH - tipRect.height - 8));
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(8, Math.min(left, viewportW - tipRect.width - 8));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };

  const onOver = (event: Event) => {
    const anchor = findCite(event.target);
    if (!anchor || !root.contains(anchor)) return;
    show(anchor);
  };
  const onOut = (event: Event) => {
    const anchor = findCite(event.target);
    if (!anchor) return;
    const related = (event as MouseEvent).relatedTarget;
    if (related instanceof Node && tip.contains(related)) return;
    scheduleHide();
  };
  const onFocusIn = (event: Event) => {
    const anchor = findCite(event.target);
    if (anchor && root.contains(anchor)) show(anchor);
  };
  const onFocusOut = (event: Event) => {
    const anchor = findCite(event.target);
    if (!anchor) return;
    const related = (event as FocusEvent).relatedTarget;
    if (related instanceof Node && tip.contains(related)) return;
    scheduleHide();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };
  const onScroll = (event: Event) => {
    // 浮层自身可滚动查看长条目，不能被自己的 scroll 事件误关。
    if (event.target instanceof Node && tip.contains(event.target)) return;
    hide();
  };

  const onBackClick = (event: Event) => {
    const btn = event.target instanceof Element ? event.target.closest<HTMLElement>(".md-ref-back") : null;
    if (!btn || !root.contains(btn)) return;
    const n = btn.dataset.refBack;
    if (!n) return;
    const target = Array.from(root.querySelectorAll<HTMLElement>(".md-cite")).find((el) =>
      (el.dataset.cites ?? "").split(",").includes(n),
    );
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("md-cite-flash");
    window.setTimeout(() => target.classList.remove("md-cite-flash"), 1800);
  };
  root.addEventListener("mouseover", onOver);
  root.addEventListener("mouseout", onOut);
  root.addEventListener("click", onBackClick);
  root.addEventListener("focusin", onFocusIn);
  root.addEventListener("focusout", onFocusOut);
  tip.addEventListener("mouseenter", cancelHide);
  tip.addEventListener("mouseleave", scheduleHide);
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", hide);

  return () => {
    root.removeEventListener("mouseover", onOver);
    root.removeEventListener("mouseout", onOut);
    root.removeEventListener("click", onBackClick);
    root.removeEventListener("focusin", onFocusIn);
    root.removeEventListener("focusout", onFocusOut);
    tip.removeEventListener("mouseenter", cancelHide);
    tip.removeEventListener("mouseleave", scheduleHide);
    document.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", hide);
    hide();
    tip.remove();
  };
}

/**
 * 参考文献折叠区。条目锚点由 enhanceCitations 在正文渲染后补；
 * 这里只负责把 refs 原文按 [1]/[2] 分段，避免整段挤成一坨。
 */
export function ReferenceSection({
  entries,
  refCount,
  open,
  onToggle,
}: {
  entries: string[];
  refCount: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <details
      id="refs"
      className="refs-collapse mt-10 rounded-lg border bg-muted/30"
      open={open || undefined}
    >
      <summary
        className="cursor-pointer select-none px-4 py-3 text-sm font-medium"
        onClick={(event) => {
          event.preventDefault();
          onToggle();
        }}
      >
        出处与资料（{refCount} 条）· 点击展开
      </summary>
      <div className="border-t px-4 py-3">
        <div className="markdown-body refs-body">
          <ManuscriptMarkdown math={false}>
            {entries.join("\n\n")}
          </ManuscriptMarkdown>
        </div>
      </div>
    </details>
  );
}
