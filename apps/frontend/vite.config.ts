import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { TanStackRouterVite } from '@tanstack/router-plugin/vite'

// ESM 下没有 __dirname，用 import.meta.url 派生
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const packageVersion = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
).version as string

// router-plugin 必须先于 react 执行：先扫描 routes/ 生成 routeTree.gen.ts，再让 react 处理 JSX
// vitest 内嵌的 vite(rolldown) 与顶层 vite(rollup) 插件类型互相冲突，按官方示例放宽为 any
const routerPlugin = TanStackRouterVite({
  target: 'react',
  autoCodeSplitting: true,
  routesDirectory: './src/routes',
  generatedRouteTree: './src/routeTree.gen.ts',
}) as any // eslint-disable-line @typescript-eslint/no-explicit-any

// Group only modules the shell already imports synchronously. Shared utilities
// would otherwise turn into dozens of tiny requests on every cold navigation.
const shellModules = new Set<string>()
const entryAssets: Plugin = {
  name: 'si6-entry-assets',
  apply: 'build',
  buildEnd() {
    shellModules.clear()
    const pending = [...this.getModuleIds()].filter(id => id.endsWith('/src/main.tsx'))
    while (pending.length) {
      const id = pending.pop()!
      if (shellModules.has(id)) continue
      shellModules.add(id)
      pending.push(...(this.getModuleInfo(id)?.importedIds ?? []))
    }
  },
  // Let the server start just the requested route alongside the shell.
  // Include transitive dependencies once, excluding the existing modulepreloads.
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      if (!bundle) return html

      // Keep early downloads, without holding the inline opening behind the app CSS.
      // Body stylesheets still precede module execution. Same CORS mode avoids a second fetch.
      const styles: string[] = []
      html = html.replace(/<link rel="stylesheet" crossorigin href="\/assets\/[^"]+\.css">/g, link => {
        styles.push(link)
        return link.replace('rel="stylesheet"', 'rel="preload" as="style"')
      })
      if (styles.length) html = html.replace('</body>', [...styles, '</body>'].join('\n'))

      const routes: Record<string, string> = {
        'catalog/$resourceId': 'reader', index: 'home', advances: 'advances',
        perspectives: 'perspectives', open: 'open', rubbish: 'rubbish',
        'inquiry/index': 'inquiry', 'ai-lab': 'ailab',
      }
      const hints: string[] = []
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || !chunk.isDynamicEntry) continue
        const route = chunk.facadeModuleId?.match(/\/src\/routes\/(.+)\.tsx\?tsr-split=component$/)?.[1]
        if (!route || !Object.hasOwn(routes, route)) continue
        const names = new Set<string>()
        function visit(file: string) {
          if (names.has(file) || !/^assets\/[a-zA-Z0-9_.-]+\.js$/.test(file) || html.includes(`"/${file}"`)) return
          names.add(file)
          const child = bundle![file]
          if (child?.type === 'chunk') child.imports.forEach(visit)
        }
        visit(chunk.fileName)
        if (names.size) hints.push(`<!--si6-${routes[route]}:${[...names].join(',')}-->`)
      }
      return html.replace('</head>', [...hints, '</head>'].join('\n'))
    },
  },
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? packageVersion),
  },
  plugins: [
    routerPlugin,
    entryAssets,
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
      // 已下线的刷题静态资源交给后端处理，避免开发服务器用 SPA 首页响应丢失的脚本。
      '/practice/assets/': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:8000',
        changeOrigin: true,
      },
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
    // PDF 文本导入的 pdfjs 是惰性块（约 500KB），首页 3D 的 three.module 也是惰性块
    //（约 750KB / gzip 190KB），都不进入首屏；只给这些已知懒块留余量。
    chunkSizeWarningLimit: 820,
    rollupOptions: {
      output: {
        codeSplitting: {
          // Avoid pulling in an entire transitive dependency just because
          // a route shares one utility with the initial page.
          includeDependenciesRecursively: false,
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'tanstack-vendor', test: /node_modules[\\/]@tanstack[\\/]/ },
            { name: 'lucide-icons', test: /node_modules[\\/]lucide-react[\\/]/ },
            { name: 'sonner-vendor', test: /node_modules[\\/]sonner[\\/]/ },
            { name: 'shell-deps', test: id => shellModules.has(id) && id.includes('node_modules') },
            {
              name: 'shell-ui',
              test: id => shellModules.has(id) && !id.includes('\0') && /\/src\/(?!routes\/|main\.tsx|routeTree\.gen).*\.tsx?$/.test(id),
            },
            {
              name: 'reading-utils',
              test: /\/src\/lib\/(evidence|first-lines|abstract|cover-theme|resource-labels|locator|url-safety|time|forum|margin-quote)\.ts$/,
            },
          ],
        },
      },
    },
  },
})
