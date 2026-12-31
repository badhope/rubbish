import Papa from 'papaparse'

import type { HistoryEntry, WrongEntry } from '../store/useAppStore'
import { formatDateTime } from './datetime'
import { sessionModeLabel } from './quiz'
import { downloadBlob, type DownloadResult } from './download'

/**
 * CSV 转义/拼装交给 PapaParse，避免继续手写引号与换行规则；
 * 公式注入防护（含全角符号与前置空白）仍在写出前统一处理。
 */
export function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const safeCell = (value: string | number): string => {
    const text = String(value)
    return typeof value === 'string' && /^\s*[=+\-@＝＋－＠]/.test(text)
      ? `'${text}`
      : text
  }
  const csv = Papa.unparse(
    {
      fields: headers.map(safeCell),
      data: rows.map((row) => row.map(safeCell)),
    },
    { newline: '\r\n' },
  )
  return `${csv}\r\n`
}

export function downloadCsv(fileName: string, csv: string): Promise<DownloadResult> {
  // UTF-8 BOM 让 Excel 正确识别中文
  return downloadBlob(fileName, new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
}

export function historyToCsv(history: HistoryEntry[]): string {
  const headers = ['完成时间', '模式', '题库', '作答', '答对', '答错', '跳过', '总题数', '正确率%', '用时秒']
  const rows = [...history].reverse().map((entry) => [
    formatDateTime(entry.finishedAt),
    sessionModeLabel(entry.mode),
    entry.collectionTitle,
    entry.answered,
    entry.correct,
    entry.wrong,
    entry.skipped,
    entry.total,
    entry.accuracy,
    entry.durationSec,
  ])
  return toCsv(headers, rows)
}

export function wrongBookToCsv(
  wrongBook: Record<string, WrongEntry>,
  resolveQuestion: (id: string) => { stem: string; collectionId: string; wrongCount: number; lastWrongAt: number; options?: string[] } | undefined,
  resolveCollectionTitle: (id: string) => string,
): string {
  const headers = ['题干', '所属题库', '错误次数', '最近出错', '最近作答', '错因', '笔记']
  const reasonLabels: Record<string, string> = {
    concept: '概念不清',
    method: '方法不对',
    careless: '粗心',
    time: '时间不够',
  }
  const rows = Object.values(wrongBook)
    .sort((a, b) => b.lastWrongAt - a.lastWrongAt)
    .map((entry) => {
      const question = resolveQuestion(entry.questionId)
      const lastAnswer = entry.lastText?.trim()
        ? entry.lastText.trim()
        : entry.lastSelection.length
          ? entry.lastSelection.map((value) => String.fromCharCode(65 + value)).join('、')
          : ''
      return [
        question?.stem ?? `（题目已删除：${entry.questionId}）`,
        resolveCollectionTitle(entry.collectionId),
        entry.wrongCount,
        new Date(entry.lastWrongAt).toLocaleString('zh-CN', { hour12: false }),
        lastAnswer,
        entry.reason ? reasonLabels[entry.reason] ?? entry.reason : '',
        entry.note ?? '',
      ]
    })
  return toCsv(headers, rows)
}

// 唯一实现在 lib/quiz.ts；此处保留导出名，避免动调用方。
