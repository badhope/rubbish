import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { TanStackRouterVite } from '@tanstack/router-plugin/vite'

// ESM 下没有 __dirname，用 import.meta.url 派生
const __dirname = path.dirname(fileURLToPath(import.meta.url))

// router-plugin 必须先于 react 执行：先扫描 routes/ 生成 routeTree.gen.ts，再让 react 处理 JSX
// vitest 内嵌的 vite(rolldown) 与顶层 vite(rollup) 插件类型互相冲突，按官方示例放宽为 any
// 开发期也把 /practice/ 当独立小站：静态文件交给 Vite 的 public 目录，
// 深链（/practice/catalog 等）回落到 public/practice/index.html，而不是 Rubbish 壳。
const practiceSpaFallback = {
  name: 'practice-spa-fallback',
  configureServer(server: {
    middlewares: {
      use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void
    }
  }) {
    server.middlewares.use((req, res, next) => {
      const [rawPath, query] = String(req.url ?? '').split('?', 2)
      if (rawPath !== '/practice' && !rawPath.startsWith('/practice/')) return next()
      if (rawPath === '/practice') {
        res.statusCode = 307
        res.setHeader('Location', `/practice/${query ? `?${query}` : ''}`)
        res.end()
        return
      }
      const relative = decodeURIComponent(rawPath.slice('/practice/'.length))
      const practiceRoot = path.resolve(__dirname, 'public/practice')
      if (path.extname(relative)) {
        const asset = path.resolve(practiceRoot, relative)
        if (!asset.startsWith(practiceRoot + path.sep) || !fs.existsSync(asset) || !fs.statSync(asset).isFile()) {
          res.statusCode = 404
          res.end('Not Found')
          return
        }
        return next()
      }
      const indexFile = path.resolve(practiceRoot, 'index.html')
      if (!fs.existsSync(indexFile)) return next()
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache')
      fs.createReadStream(indexFile).pipe(res)
    })
  },
} as any // eslint-disable-line @typescript-eslint/no-explicit-any

const routerPlugin = TanStackRouterVite({
  target: 'react',
  autoCodeSplitting: true,
  routesDirectory: './src/routes',
  generatedRouteTree: './src/routeTree.gen.ts',
}) as any // eslint-disable-line @typescript-eslint/no-explicit-any

export default defineConfig({
  plugins: [
    practiceSpaFallback,
    routerPlugin,
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    // 容器内运行时 localhost 指向容器自身，需用 compose 服务名；本地默认保持 localhost
    host: true,
    proxy: {
      // 开发期把 /api 转发到 backend，避免 CORS 与 cookie 域问题（refresh token cookie path=/api/auth）
      '/api': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  test: {
    // jsdom 单文件冷启动约 18–24s，4 核全量会顶到 6 分钟；happy-dom 冷启动更轻。
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    css: true,
    // 单文件 jsdom 冷启动约 18s；4 核机器上固定 4 worker，全量约 5–6 分钟。
    // 不给单测设 5s 默认超时，避免慢渲染被误判为失败。
    maxWorkers: 4,
    // vmThreads 每个 worker 复用一次 DOM 环境，仍保留文件间隔离。
    pool: 'vmThreads',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // 排除 E2E 测试目录：playwright spec 不应被 vitest 执行。
    // （node_modules / dist / cypress 为 vitest 默认排除，此处显式声明以避免
    // 数组覆盖行为导致默认值丢失）
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**', '**/cypress/**'],
    coverage: {
      provider: 'v8',
      // include 会枚举命中 glob 的**全部**文件（含从未被任何测试导入的），未测文件以 0% 计入。
      // 这样才能暴露 src/routes/**（页面组件，当前 0 测试）这类整片盲区——
      // 只报"被触及文件"时是 69%，真实值只有 ~9%。
      // 注意：vitest 4 已移除 coverage.all，不要再写回该选项（tsc 会报 TS2769）。
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/routeTree.gen.ts', // 自动生成
        'src/vite-env.d.ts',
        'src/**/__tests__/**',
        // shadcn/ui 组件是第三方生成代码，覆盖它没有意义
        'src/components/ui/**',
      ],
      reporter: ['text', 'json-summary'],
    },
  },
  build: {
    // 投稿预览的 pagedjs 是惰性块（约 510KB），不进入任何首屏；只给这个已知懒块留余量。
    chunkSizeWarningLimit: 520,
    rollupOptions: {
      output: {
        // 用函数式而非对象式：node_modules 中可能不存在的包不会触发拼写错误
        // id 在 vite 里统一规范化为 unix 风格，跨平台安全
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor'
          }
          if (id.includes('@tanstack')) return 'tanstack-vendor'
          // Radix 不单独打全局 vendor，让页面用到的组件跟随路由入块。
          // Lucide 图标原本被拆成 50 多个几百字节的 chunk；合并成一个 vendor
          // 后首屏 gzip 多约 18KB，但少 50 个请求，目录与论坛切换更稳。
          if (id.includes('/node_modules/lucide-react/')) return 'lucide-icons'
          if (id.includes('/node_modules/sonner/')) return 'sonner-vendor'
          // pagedjs 只在投稿预览里动态加载；它自带 css-tree，单独命名便于按懒块预算。
          if (id.includes('/node_modules/pagedjs/')) return 'pagedjs-vendor'
        },
      },
    },
  },
})
