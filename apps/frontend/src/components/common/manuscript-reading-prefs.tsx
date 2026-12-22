import { useSyncExternalStore } from "react";
import { useLang } from "@/lib/i18n";

/** 阅读偏好：字号/行距/衬线，localStorage 持久化（跨篇生效）。 */
export interface ReadingPrefs {
  fontScale: number;
  lineHeight: number;
  serif: boolean;
}

const READING_PREFS_KEY = "rubbish.reading-prefs";
const DEFAULT_PREFS: ReadingPrefs = { fontScale: 1, lineHeight: 1.85, serif: false };

function loadReadingPrefs(): ReadingPrefs {
  try {
    const raw = localStorage.getItem(READING_PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ReadingPrefs>;
      return {
        fontScale: Math.min(1.5, Math.max(0.85, p.fontScale ?? 1)),
        lineHeight: Math.min(2.4, Math.max(1.5, p.lineHeight ?? 1.85)),
        serif: p.serif ?? false,
      };
    }
  } catch {
    /* 忽略损坏数据 */
  }
  return { ...DEFAULT_PREFS };
}

let currentPrefs: ReadingPrefs = loadReadingPrefs();
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== READING_PREFS_KEY) return;
    currentPrefs = loadReadingPrefs();
    onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot() {
  return currentPrefs;
}

function getServerSnapshot() {
  return DEFAULT_PREFS;
}

export function useReadingPrefs() {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const update = (patch: Partial<ReadingPrefs>) => {
    const next: ReadingPrefs = {
      fontScale: Math.min(1.5, Math.max(0.85, patch.fontScale ?? prefs.fontScale)),
      lineHeight: Math.min(2.4, Math.max(1.5, patch.lineHeight ?? prefs.lineHeight)),
      serif: patch.serif ?? prefs.serif,
    };
    next.fontScale = Math.round(next.fontScale * 100) / 100;
    currentPrefs = next;
    try {
      localStorage.setItem(READING_PREFS_KEY, JSON.stringify(next));
    } catch {
      /* 私密模式忽略 */
    }
    listeners.forEach((listener) => listener());
  };
  return { prefs, update };
}

/** 「更多」抽屉里的阅读设置：和正文上的 Aa 共用同一份偏好。 */
export function ReadingPrefsControls() {
  const en = useLang() === "en";
  const { prefs, update } = useReadingPrefs();
  const lineSteps = [1.6, 1.85, 2.15];
  const nextLine = () => {
    const index = lineSteps.findIndex((v) => Math.abs(v - prefs.lineHeight) < 0.01);
    update({ lineHeight: lineSteps[(index + 1) % lineSteps.length] });
  };
  return (
    <div className="reading-prefs">
      <div className="reading-prefs-head">
        <span>{en ? "Reading settings" : "阅读设置"}</span>
        <span>{Math.round(prefs.fontScale * 100)}%</span>
      </div>
      <div className="reading-prefs-actions">
        <button
          type="button"
          aria-label={en ? "Smaller text" : "减小字号"}
          onClick={() => update({ fontScale: prefs.fontScale - 0.08 })}
        >
          A−
        </button>
        <button
          type="button"
          aria-label={en ? "Larger text" : "增大字号"}
          onClick={() => update({ fontScale: prefs.fontScale + 0.08 })}
        >
          A+
        </button>
        <button
          type="button"
          title={en ? "Cycle line spacing" : "切换行距"}
          onClick={nextLine}
        >
          {en ? "Spacing" : "行距"} {prefs.lineHeight.toFixed(2)}
        </button>
        <button
          type="button"
          aria-pressed={prefs.serif}
          title={en ? "Toggle serif / sans-serif" : "切换正文字体（衬线/无衬线）"}
          onClick={() => update({ serif: !prefs.serif })}
        >
          {prefs.serif ? (en ? "Serif" : "衬线") : en ? "Sans" : "无衬线"}
        </button>
      </div>
    </div>
  );
}
