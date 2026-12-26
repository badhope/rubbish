/** 文件查看器分流与轻量 CSV 预览。
 *
 * 只做浏览器内可确定的部分；CSV/TSV 交给已在项目内使用的 PapaParse。
 * - 图片/PDF 用 object URL 直接渲染；
 * - CSV/TSV 解析前 100 行、20 列；
 * - 代码/纯文本用 <pre>，HTML 不当 HTML 渲染；
 * - Word/Excel/ZIP 明确走下载兜底，不假装能预览。
 */

import Papa from "papaparse";

export type FileViewerKind = "image" | "pdf" | "csv" | "text" | "unsupported";

const IMAGE_EXT = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "avif",
  "svg",
]);
const TEXT_EXT = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "yaml",
  "yml",
  "toml",
  "ini",
  "log",
  "py",
  "js",
  "jsx",
  "ts",
  "tsx",
  "css",
  "scss",
  "html",
  "htm",
  "xml",
  "sh",
  "bash",
  "sql",
  "java",
  "c",
  "h",
  "cpp",
  "go",
  "rs",
  "rb",
  "php",
]);
const CSV_EXT = new Set(["csv", "tsv"]);

function extension(filename: string): string {
  const name = filename.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function detectFileViewer(
  filename: string,
  contentType?: string | null,
): FileViewerKind {
  const ext = extension(filename);
  const mime = (contentType ?? "").toLowerCase().split(";")[0].trim();
  if (IMAGE_EXT.has(ext) || mime.startsWith("image/")) return "image";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (
    CSV_EXT.has(ext) ||
    mime.includes("csv") ||
    mime.includes("tab-separated-values")
  )
    return "csv";
  if (
    TEXT_EXT.has(ext) ||
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml"
  ) {
    return "text";
  }
  // docx/doc/xlsx/xls/zip 等二进制格式浏览器无法内联预览；fallback 必须给下载入口。
  return "unsupported";
}

export interface DelimitedPreview {
  rows: string[][];
  totalRows: number;
  truncated: boolean;
  columns: number;
}

/** 解析 CSV/TSV 文本；交给 PapaParse，预览只保留前若干行/列。 */
export function parseDelimitedPreview(
  text: string,
  delimiter = ",",
  maxRows = 100,
  maxColumns = 20,
): DelimitedPreview {
  const parsed = Papa.parse<string[]>(text, {
    delimiter,
    skipEmptyLines: "greedy",
  });
  const allRows = parsed.data.filter(
    (row) => Array.isArray(row) && row.some((cell) => String(cell ?? "").trim() !== ""),
  );
  const totalRows = allRows.length;
  const columns = allRows.reduce(
    (max, row) => Math.max(max, row.length),
    0,
  );
  const rows = allRows.slice(0, maxRows).map((row) => row.slice(0, maxColumns));
  return {
    rows,
    totalRows,
    truncated: totalRows > rows.length || columns > maxColumns,
    columns,
  };
}
