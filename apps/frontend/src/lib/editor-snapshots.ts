/** 编辑器版本快照：只存本机 localStorage，按文档 key 隔离。 */

import { diffArrays } from "diff";

export interface EditorSnapshot {
  id: string;
  at: number;
  content: string;
}

export interface DiffLine {
  type: "same" | "add" | "remove";
  text: string;
  oldLine?: number;
  newLine?: number;
}

const PREFIX = "rubbish-editor-snapshots:v1:";
export const MAX_SNAPSHOTS = 8;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function keyFor(docKey: string): string {
  return `${PREFIX}${docKey}`;
}

export function loadEditorSnapshots(docKey: string): EditorSnapshot[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(keyFor(docKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is EditorSnapshot =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as EditorSnapshot).id === "string" &&
          typeof (item as EditorSnapshot).at === "number" &&
          typeof (item as EditorSnapshot).content === "string",
      )
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_SNAPSHOTS);
  } catch {
    return [];
  }
}

function persist(docKey: string, snapshots: EditorSnapshot[]): void {
  const store = storage();
  if (!store) return;
  try {
    if (snapshots.length === 0) store.removeItem(keyFor(docKey));
    else
      store.setItem(
        keyFor(docKey),
        JSON.stringify(snapshots.slice(0, MAX_SNAPSHOTS)),
      );
  } catch {
    // 存储满或隐私模式：调用方决定是否提示，这里不抛出。
  }
}

export function saveEditorSnapshot(
  docKey: string,
  content: string,
): EditorSnapshot {
  if (!content.trim()) throw new Error("正文为空，没有可保存的版本");
  const existing = loadEditorSnapshots(docKey);
  const latest = existing[0];
  if (latest && latest.content === content) return latest;
  const snapshot: EditorSnapshot = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(),
    content,
  };
  persist(docKey, [snapshot, ...existing].slice(0, MAX_SNAPSHOTS));
  return snapshot;
}

export function deleteEditorSnapshot(
  docKey: string,
  id: string,
): EditorSnapshot[] {
  const next = loadEditorSnapshots(docKey).filter((item) => item.id !== id);
  persist(docKey, next);
  return next;
}

/** 行级对比交给 jsdiff；行号按原/新文档分别递增。 */
export function diffEditorLines(
  beforeText: string,
  afterText: string,
): DiffLine[] {
  const chunks = diffArrays(beforeText.split("\n"), afterText.split("\n"));
  const rows: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;
  for (const chunk of chunks) {
    for (const text of chunk.value) {
      if (chunk.removed) {
        rows.push({ type: "remove", text, oldLine: oldLine++ });
      } else if (chunk.added) {
        rows.push({ type: "add", text, newLine: newLine++ });
      } else {
        rows.push({ type: "same", text, oldLine: oldLine++, newLine: newLine++ });
      }
    }
  }
  return rows;
}
