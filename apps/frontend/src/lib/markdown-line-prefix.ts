export interface LinePrefixResult {
  value: string
  selectionStart: number
  selectionEnd: number
}

/**
 * 给当前行（或跨行选区）加上 Markdown 行前缀。
 * 空行也要落前缀，这样在文末新起一段后点标题/列表/引用不会“点了没反应”；
 * 折叠光标落在行尾，避免把整行选中后一打字就把原文覆盖掉。
 */
export function applyLinePrefix(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  prefix: string,
): LinePrefixResult {
  const start = Math.max(0, Math.min(selectionStart, value.length))
  const end = Math.max(start, Math.min(selectionEnd, value.length))
  const lineStart = (start > 0 ? value.lastIndexOf('\n', start - 1) : -1) + 1
  const lineEndIdx = value.indexOf('\n', end)
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx
  const lines = value.slice(lineStart, lineEnd).split('\n')
  const blankOnly = lines.every((line) => !line.trim())
  const transformed = lines
    .map((line) =>
      line.trim() || blankOnly ? prefix + line : line,
    )
    .join('\n')
  const next = value.slice(0, lineStart) + transformed + value.slice(lineEnd)
  if (start === end) {
    const currentLine = value.slice(lineStart, start)
    const lineWillPrefix = lines.every((line) => !line.trim())
      ? true
      : currentLine.trim().length > 0 ||
        value.slice(start, lineEnd).trim().length > 0
    const caret = start + (lineWillPrefix ? prefix.length : 0)
    return { value: next, selectionStart: caret, selectionEnd: caret }
  }
  return {
    value: next,
    selectionStart: lineStart,
    selectionEnd: lineStart + transformed.length,
  }
}