#!/usr/bin/env node
/**
 * 把刷题模块（原独立 SPA）的全局 CSS 收进 .tx-root 作用域，生成可直接并入
 * Rubbish 主站的 practice.css。原样式放在 src/practice/styles/raw/ 保留，
 * 修改原样式后重新运行本脚本即可。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const rawDir = path.join(root, 'src/practice/styles/raw')
const outFile = path.join(root, 'src/practice/styles/practice.css')
const order = [
  'tokens.css', 'base.css', 'layout.css', 'pages.css', 'practice.css',
  'tutor.css', 'navigation.css', 'ai.css', 'mobile.css', 'print.css',
]

function scopeSelector(sel) {
  const s = sel.trim()
  if (!s) return s
  if (s === ':root') return '.tx-root'
  if (s.startsWith(':root')) return '.tx-root' + s.slice(':root'.length)
  if (s === 'html') return '.tx-root'
  if (s.startsWith('html[')) return '.tx-root' + s.slice(4)
  if (s.startsWith('html ')) return '.tx-root ' + s.slice(5)
  if (s === 'body') return '.tx-root'
  if (s.startsWith('body[')) return '.tx-root' + s.slice(4)
  if (s.startsWith('body ')) return '.tx-root ' + s.slice(5)
  if (s.startsWith('[data-theme')) return '.tx-root' + s
  if (s.startsWith('.tx-root')) return s
  return `.tx-root ${s}`
}

let combined = ''
for (const file of order) {
  const css = fs.readFileSync(path.join(rawDir, file), 'utf8')
  const ast = postcss.parse(css, { from: file })
  ast.walkRules((rule) => {
    const parent = rule.parent
    if (parent && parent.type === 'atrule' && /keyframes$/i.test(parent.name)) return
    rule.selectors = rule.selectors.map(scopeSelector)
  })
  combined += `\n/* ===== ${file} ===== */\n` + ast.toString()
}
fs.writeFileSync(outFile, combined.trimStart(), 'utf8')
console.log(`scoped CSS written: ${path.relative(root, outFile)} (${(combined.length / 1024).toFixed(0)} KB)`)
