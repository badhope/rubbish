# SI6 业务场景与产品体验审计（2026-12-31）

上一轮以「测试是否通过、接口是否跑通」为标准；本轮改为**按真实用户场景判断是否合乎业务标准**：一个真实读者/作者/小组成员/手机用户能否顺畅完成想做的事，入口是否找得到、状态是否保留、失败是否有反馈、文案与操作是否符合场景。

## 一、审计范围与方法

- 桌面端（1440×1000）与手机端（390×844）分别以真实账号登录，巡检 22+ 个页面：首页、目录、作品正文、书库与阅读器、搜索、论坛、想法、消息、我的主页、创作台、我的创作、互评台、阅读小组、练习、工具箱/学术助手、合集、管理后台。
- 逐项观察：首屏与滚动后的实际内容、空态/加载/错误态、表单空提交与校验、筛选/切换、移动端是否横向溢出、旋转屏幕状态是否保留、控制台与 5xx。
- 发现的问题按「用户能否完成目标任务」分级，能直接修复的在同轮修复并做后端测试 + 真实线上 E2E + 截图验收。

## 二、场景审计结论

| 模块 / 真实场景 | 结论 | 说明 |
| --- | --- | --- |
| 访客浏览、目录筛选、搜索、作品正文、书库阅读器 | 通过 | 搜索提交会同步 URL；作品与书库可打开；首屏以下内容随滚动正常加载；桌面/手机无横向溢出 |
| 论坛、想法、消息 | 通过 | 发主题帖编辑器正常打开，空发布受控；想法空内容时发布按钮禁用；消息筛选可用；手机端无溢出 |
| 阅读小组：私密共读 | **本轮修复** | 见 P1-1、P1-2 |
| 创作台：放弃旧草稿重新开始 | **本轮修复** | 见 P1-3 |
| 我的创作：待修改稿件的下一步 | **本轮修复** | 见 P2-1 |
| 写作与手机旋转 | **本轮修复** | 见 P2-3 |
| 练习、工具箱、学术助手、合集、管理后台 | 通过 | 页面可达、无控制台错误、无布局溢出；练习本地进度与说明一致 |
| 互评与审阅、个人主页 | 通过 | 列表与详情可打开，操作条固定在可见位置 |

## 三、发现与修复

### P1-1 私密阅读小组刷新后消失，且没有任何邀请入口
- **场景**：用户创建「私密小组」共读，刷新页面后「我的小组」找不到；后端提示“私密小组仅可通过邀请加入”，但全站没有邀请成员接口或入口。
- **原因**：前端只请求公开列表，后端 `mine=true` 还把未加入的公开小组混进“我的”结果；`join` 对私密小组直接 403 却没有邀请路径。
- **修复**：`GET /api/reader/reading-groups?mine=true` 改为严格只返回我创建/加入的小组；新增 `POST /api/reader/reading-groups/{id}/members`（仅创建者、按站内用户名邀请、同租户校验、重复邀请幂等）；前端增加「公开小组 / 我的小组」切换、私密标记、创建者邀请输入框。

### P1-2 绑定共读作品只能手填数字编号
- **场景**：读者想绑定一篇作品一起读，但界面上只有“作品编号，例如 232”，普通用户无从得知编号。
- **修复**：增加作品搜索框（按标题/作者/关键词，回车或按钮搜索，结果列表显示 `#编号 · 作者 · 年份` 与绑定按钮）；保留“按编号绑定”作为兜底；无结果、搜索失败都有明确提示。

### P1-3 草稿无法放弃，每次进入 `/write` 都被旧草稿恢复
- **场景**：用户写了一半不想写了，清空标题和正文后离开，下次进入创作台旧草稿又回来了；全站没有“清空/放弃草稿”的入口。
- **修复**：创作台在存在草稿内容时显示「清空草稿」，确认后调用 `DELETE /api/submissions/draft` 并删除本机草稿、取消待执行的自动保存定时器，回到空白状态；空稿不会再触发自动保存而复活。

### P2-1 “我的创作”待修改稿件操作列空白
- **场景**：两篇「待小改」稿件（桌面端表格、手机端卡片）右侧没有操作按钮，作者看不出下一步点哪里。
- **修复**：未公开稿件在桌面与手机端都显示明确的「处理 / 处理稿件」或「查看详情」并带箭头；点击进入原有详情弹窗（含“修改作品”“更新版本”等操作）。

### P2-2 手机端文案与筛选栏体验
- 阅读小组空态在手机端写“从左侧选择”，手机没有左侧栏 → 改为“从列表中选择一个小组，查看共读书目与讨论。”
- “我的创作”手机端状态筛选 6 个标签折成两行 → 改为横向可滚动单行。
- 阅读小组列表加载失败时原本误显示“还没有公开小组” → 现在显示加载失败与重试。

### P2-3 手机横竖屏旋转丢失页面状态
- **场景**：手机从竖屏（390×844）转到横屏（844×390）时，视口越过 768px 断点，根布局从 `MobileAppShell` 切入 `AppShell` 会重建页面，正在编辑的正文、打开的发帖框或选中的消息筛选会丢失。
- **修复**：`useIsMobile` 的媒体查询补充 `(max-height: 480px) and (pointer: coarse)`，触摸设备横屏继续沿用移动端壳层；桌面指针设备不受影响。

## 四、验证结果

### 自动化测试与构建
- 后端：`1597 passed, 16 skipped`（新增 2 个阅读小组业务测试）；`ruff check`、`mypy app`（441 文件，0 错误）通过。
- 前端：`143 files / 722 tests passed`；typecheck、eslint 通过；生产构建通过（37.06s）；线上发布构建也已通过。
- 版本：`2.19.7 → 2.19.8 → 2.19.9`，三端 main 同步。

### 线上真实 E2E（2.19.8 / 2.19.9）
- 创建私密小组 → 刷新页面 → 切到「我的小组」仍能看到并打开；搜索“冬天起床”绑定作品 #232；更新进度 40%；邀请自己（幂等）返回成功；组内发言成功；解散小组后列表不再残留。
- 创作台旧测试草稿点击「清空草稿」→ 确认弹窗 → 标题与正文清空；刷新页面后保持空白。已同步清理此前遗留的自动化测试草稿。
- 我的创作桌面端「处理」按钮 2 个、手机端「处理稿件」2 个，均对应待修改稿件；手机端筛选标签单行可滚动。
- 手机上下文（触摸 + 移动 UA）竖屏切横屏后，消息页「互评」筛选仍保持选中，页面无横向溢出、无控制台错误。
- 线上健康检查：`/api/health` 返回 `{"status":"ok","version":"2.19.9"}`；当次发布 `RELEASE_OK 2.19.9 @ 0193b65b98c4737b12ab3b2e09bdcc045f41e633 slot=blue`；当日 Nginx 5xx 计数 0；临时验收数据已清理。

## 五、未在本轮改动（说明）
- 手机浏览器标签页被系统回收后，页面内未保存的本地组件状态仍可能丢失；正文草稿已有本机/云端双保存，其他表单类状态属于浏览器生命周期限制，后续如需要可单独做会话恢复。

---

## 六、深层体验打磨：主题、首屏、加载、消息与工作台（v2.20.0 → v2.20.1）

这一轮从「功能能不能走通」再往前走一步：用户打开页面第一眼看到什么、标题与主按钮是否属于同一个产品、等接口时画面是否安定、消息与工作台是否符合成熟应用的使用习惯。改动清单如下。

### 1. 主题：大一统里保留细微的栏目差别
- **问题**：`HueSync` 按路由给 `<html>` 写 `data-hue`，而 `--h-band`、`--primary` 直接取板块深色，文章页是棕、论坛是绿、栏目页是蓝，切页像换了一套产品；顶栏又并排放了「可访问性 / 隐私政策 / 反馈」等一排小字。
- **改动**：`--primary` 统一为近墨色（暗色为白）；`--h-band` 改为 `color-mix(in oklab, var(--h-deep) 14%, #0b0c0e)`，顶部栏、标题板、页脚只保留一成左右的栏目色；栏目色退到链接、纸色、选中标签、进度环等小面积位置。顶栏的可访问性与隐私政策移入「更多」菜单与页脚，顶栏只留工具/书库/反馈。
- **效果**：首页保持纯黑，文章、论坛、栏目页的标题带分别带一点暖棕、墨绿、藏蓝的近黑；全站主按钮和选中态统一，既不再生硬换肤，也不是每个地方完全一样。

### 2. 首屏信息层级与标题体系
- **阅读小组**接入全站统一的 `PageHeader`（Masthead 标题板），桌面端/手机端标题与说明一致；首次加载显示 shimmer 骨架，不再先闪一下「还没有公开小组」的空态。
- **工作台概览**从单列长卡片改为「左边待办 + 右边最近消息」的双列布局（手机端自动堆叠）：状态卡数字未返回时显示骨架条而不是「—」；待办加载用统一的动态等待；右侧「最近消息」显示未读总数与最近 3 条未读标题/时间/摘要，底部直达消息中心和通知偏好。打开工作台能直接回答「有什么要处理、哪些消息没看、下一步去哪」。

### 3. 消息中心功能补齐
- **通知搜索**：后端 `GET /api/notifications?q=` 同时匹配标题与正文（`icontains(autoescape=True)`，`%`/`_` 按字面量处理）；前端输入 350ms 防抖后写入 URL 的 `q`，支持清空、无结果引导，并保留分类/未读/分页组合。`placeholderData` 保留上一页内容，搜索和翻页不闪骨架。
- **分类未读数**：`GET /api/notifications/unread-count` 新增 `by_category`；通知页分类标签显示未读数（为 0 不显示）。搜索框与「只看未读」同一行、分类标签单独一行，手机 390px 下不溢出也不挤成一团。
- **私信会话搜索（v2.20.1）**：私信面板可按联系人昵称、用户名或最后一条消息关键词即时筛选，无匹配时给出明确提示；消息中心通知与私信两端都有搜索。

### 4. 加载态统一
- 新增 `InlineLoading`（三点呼吸动画 + 文案，尊重 `prefers-reduced-motion`），替换论坛编辑器/楼层、私信、通知偏好、首页等待、新闻详情、个人主页、想法评论、工作台等散落的纯文字「加载中…」。
- 列表/内容等待继续用 `LoadingSkeleton` 或各页结构化骨架：消息列表、阅读小组列表、私信、工作室新闻、个人主页等；工作台卡片用数字骨架条。

### 5. 验证
- **后端（合并 2.19.10 后全量）**：`1607 passed, 16 skipped`（含新增通知搜索/分类未读 2 个测试）；`ruff check`、`mypy app`（443 文件，0 错误）通过。
- **前端**：`npm run typecheck`、`npm run lint` 通过；Vitest `143 files / 722 tests passed`；生产构建通过。
- **线上发布**：v2.20.0 `RELEASE_OK 2.20.0 @ 8e7019f8 slot=green`；v2.20.1 接续发布（同版本语义补丁）；`/api/health` 返回 `2.20.x`；当日 Nginx 5xx=0。
- **线上真实登录巡检（1440×1000 桌面 / 390×844 手机）**：
  - `/messages` 显示全部 62 未读与分类徽标 `回复与评论 16 / 互评 32 / 投稿 13 / 认领 1`；`/messages?q=审稿` 命中并保留上一页内容；手机端搜索框、只看未读、分类标签、消息列表单屏正常且 `overflowX=0`。
  - `/studio` 显示四张状态卡、待办与最近消息；手机端 2×2 状态卡、待办、最近消息下滑可达，无横向溢出。
  - `/reading-groups` 使用统一标题板；接口延迟 5s 截图确认显示 shimmer 骨架、不闪空列表。
  - `/catalog/232` 桌面亮/暗、手机亮色首屏正常，标题带只带轻微暖色；暗色下主按钮为白、正文与侧栏对比正常。
  - 加载态截图：`ux-2200/loading-reading-groups.png`、`ux-2200/loading-messages.png`；桌面/手机/暗色截图均在 `/home/user/Doubao/chats/38460749624144642/ux-2200/`，巡检脚本使用后已删除，无临时数据写入。

---

## 七、动效、可视化与细节打磨（v2.21.0）

这一轮重点不在加新页面，而是让已有页面「动起来」并且动作有统一语法：卡片、图表、进度、列表切换、加载态、暗色图表都要像同一个产品。

### 1. 统一的动效与切换组件
- 新增可复用的 `.motion-swap` 内容入场（淡入 + 6px 上移，240ms，`prefers-reduced-motion` 关闭），接入消息通知分类切换、私信会话切换、我的页签切换、阅读小组详情切换。
- 工作台四张状态卡改用 `Reveal` 错峰入场（上限 420ms），数字使用 `CountUp` 滚动到真实值；卡片统一 `motion-card` 悬停反馈（上浮 2px + 边框/阴影过渡，触屏不位移）。
- 移动端导航抽屉补充 `motion-reduce:transition-none`，减少动效用户不再看到抽屉滑动。

### 2. ProgressMeter 进度可视化组件
- 新增 `components/common/progress-meter.tsx`：统一的进度轨道 + 从左长出的填充动画 + `role="progressbar"` / `aria-valuemin/max/now/valuetext`，越界值自动夹紧；配套 2 条 Vitest 单测。
- 用于阅读小组共读进度（替代裸 `div` 宽度）、后台「近 7 天读者漏斗」与周期报告漏斗；报告里 0 会话步骤保留空轨，不伪造进度。

### 3. 图表主题化与动态效果
- 修复深色模式下后台图表仍是浅色坐标轴/标签/提示框的问题：新增 `useChartTheme`，读取当前主题和 `data-palette` 解析后的 `--chart-1..5 / --border / --muted-foreground / --card / --foreground`，并通过 `MutationObserver` 在切换主题或色板时通知 EChart 重新取样。
- `EChart` 默认色板、文字色、tooltip 背景/边框改用主题 token，支持 `animationDurationUpdate`；后台趋势/热门页面/来源图与周期报告折线图的坐标轴、标签、图例全部走主题 token。
- 创作数据趋势线增加描线入场（`trend-draw` + `trend-area-in`），来源环图使用 `pathLength=100` 分段生长（`traffic-seg-in`，逐段延迟），减少动效下全部关闭。
- 创作数据加载从一行「正在整理创作数据…」改为完整骨架屏（头部 + 指标卡 + 趋势 + 环图 + 右侧列），避免加载完成后的布局跳动。

### 4. 阅读小组交互细节
- 打开小组增加 `detailLoadingId` 等待态（按钮 `aria-busy`、空详情显示 InlineLoading、已有详情显示「正在更新…」），并用请求序号防止快速切换小组时旧响应覆盖新选择。
- 解散小组从浏览器原生 `window.confirm` 改为站内 `ConfirmDialog`（危险操作样式、说明文字、取消/确认按钮），按键可达。
- 搜索作品时按钮显示旋转等待图标并带 `aria-busy`。

### 5. 验证
- **前端静态检查**：`npm run typecheck`、`npm run lint` 通过；Vitest `144 files / 724 tests passed`（新增 `ProgressMeter` 测试）。
- **线上发布**：`RELEASE_OK 2.21.0 @ a887cc3f slot=green`，`/api/health` 返回 2.21.0，当日 Nginx 5xx=0；已同步 GitHub（合并上游 #89 后 rebase）、Gitee、GitCode 三端 main。
- **真实登录巡检（桌面 1440×1000 / 手机 390×844，`?lang` 中文）**：
  - `/studio` 四张状态卡错峰入场并滚动到真实值 2/2/4/2；手机端 2×2 卡片、待办正常，`overflowX=0`。
  - `/me?tab=creator` 延迟 `/api/me/creator` 时截到完整骨架屏（32 个 shimmer 块）；加载完成趋势线 `animation-name=trend-draw`、面积 `trend-area-in`、环图 3 段 `traffic-seg-in`；手机端趋势与环图完整显示，`overflowX=0`。
  - `/admin` 站点数据总览：读者漏斗 6 条 `ProgressMeter`、3 个 canvas 图表正常渲染；切换暗色后坐标轴/标签可读、条形/漏斗转为深色主题下的浅色与纸色，无控制台错误；亮暗截图对比确认。
  - `/messages` 点击「互评」分类切换后列表带 `content-swap-in` 入场且保留 32 条分类结果；手机端搜索、分类 chips 两行不溢出。
  - `/reading-groups` 创建临时私密小组「动效验收临时小组」→ 绑定作品 232 → 更新进度 40% → 进度条 `aria-valuetext="进度 40%"` → 点击解散弹出站内确认框 → 确认后列表与详情清理完毕，临时数据未残留；手机端标题板与表单堆叠正常，`overflowX=0`。
  - 减少动效上下文：`data-view-transition=false`，入场过渡归零，无 layout 副作用。
- **截图归档**：`/home/user/Doubao/chats/38460749624144642/ux-2210/`（`desktop-studio.png`、`desktop-creator-loading.png`、`desktop-creator.png`、`desktop-admin-funnel.png`、`desktop-admin-charts.png`、`desktop-admin-charts-dark.png`、`desktop-messages-category.png`、`desktop-reading-groups.png`、`desktop-reading-groups-confirm.png`、`desktop-reading-groups-after.png`、`mobile-studio.png`、`mobile-messages.png`、`mobile-creator.png`、`mobile-reading-groups.png`，以及 `report.json` / `report2.json` / `report3.json` / `mobile-report.json`）。巡检脚本已删除。


---

## 八、以人为本的字号与可视化（v2.22.0）

这一轮从读者实际坐在屏幕前的感受出发：上一版虽然加了动效和图表，但界面上仍大量使用 9–12px 的微缩文字，创作数据还藏在折叠区里，后台图表标签也只有 9–10px。改动如下。

### 1. 界面字号整体抬升
- **语义字号**：在 `index.css` 的 `@theme` 中重设 `--text-xs: 0.8125rem`（13px，行高 1.45）、`--text-sm: 0.9375rem`（15px，行高 1.55）、`--text-base: 1rem`（16px，行高 1.65）；不改根字号，避免连带放大间距撑破版面。
- **组件硬编码字号**：对前端 129 个 TSX 文件中 818 处 `text-[Npx]` 做统一抬升：9/9.5/10/10.5px → 12px，11/11.5/12/12.5px → `text-xs`（13px），13/13.5px → 14px；同时修正 1 处过紧的 `leading-3`。
- **样式表字号**：对 9 个主样式表里低于 13px 的 `font-size` 声明（含行内单行规则）同步抬升，最小 12px、说明性文字 13px，`.progress-meter` 等组件同步到可读字号。
- 目标不是把所有字都放大，而是把「看不清的小字」抬到 12px 以上，保留标题、正文、说明三级层次；中文在 11px 以下发虚、在 12px 以下容易疲劳，本次以 13px 作为辅助信息默认值。

### 2. 工作台的稿件进度分布
- 新增 `components/studio/workflow-visual.tsx` 与对应环图样式：用 `/me/profile` 的真实 `work_stats` 拆分已公开、审核中、待修改、草稿与其他状态；按 `total` 口径对剩余状态补「其他状态」，不把未知状态藏掉。
- 圆心默认显示全部稿件数，悬停或键盘聚焦某一图例时切换为该状态的数量与占比；图例点击直达对应列表（草稿 → `/write`，审核中 / 待修改 / 已公开 → 带状态筛选的「我的创作」）。加载时显示与成品同尺寸的骨架，空态引导写第一篇。
- 环图色块使用现有 `--chart-1 / --chart-4 / --absurd / --chart-5 / --chart-3` 主题 token，暗色和四套色板自动适配。

### 3. 我的空间默认展示创作数据
- 把「创作数据」从页面最下方折叠区移到「创作进度」之后，并用受控按钮默认展开（`aria-expanded` 可收起），进入 `/me?tab=creator` 即可看到阅读/收藏/回应/关注者、近 30 天访问趋势、来源环图与作品表现。
- 这解决了「有图但看不到」的问题：此前必须先点开折叠区才触发 `CreatorCenter` 加载，首次进入看不到任何可视化。

### 4. 阅读小组共读概览
- 新增通用 `ProgressRing` 组件（SVG 圆环、`pathLength=100` 弧长、数值夹紧、圆环填充过渡、`role="img"` 与「平均共读进度 NN%」读屏名称、减少动效关闭过渡），配套 2 条 Vitest 单测。
- 阅读小组详情头部加入概览条：环形平均共读进度 + 成员数、共读书目数、组内讨论数三个真实计数；无书目时显示 0% 与「暂无书目」，不伪造进度。

### 5. 图表文字放大
- 后台 `PageViewTrend` / `TopPathsBar` / `ReferrerBar` 与周期报告的坐标轴、数值标签、图例字号由 9–10px 提升至 12px；`EChart` 全局文字与 tooltip 提到 13px；趋势图高度 230→250、排行图 280→300，热门路径标签宽度 150→168，长路径更易辨认。

### 6. 首轮截图复核后的补丁（v2.22.1）
- 首轮线上截图发现：桌面工作台图例被 2 列布局把数量与箭头拉到卡片两端；「我的空间」展开后外层标题与 `CreatorCenter` 内层「创作数据」重复；手机端「读者从哪来」右侧「51 次打开」被挤成两行。已分别改为四列紧凑图例卡片、嵌入态去掉内层大标题只保留摘要条、计数加 `shrink-0 whitespace-nowrap`；嵌入态加载骨架同步去重。
- 阅读小组验收时因第一次脚本选择器误中隐藏导航抽屉导致临时小组多次创建；已改用真实站内解散流程逐一清理，最终 `我的小组` 列表为空。属验收脚本问题，不是产品缺陷。

### 7. 验证
- **前端静态检查**：`npm run typecheck`、`npm run lint` 通过；Vitest `145 files / 726 tests passed`（新增 `ProgressRing` 2 条测试）。
- **构建与发布**：2.22.0 `RELEASE_OK 2.22.0 @ 85ee9dd6 slot=blue`；2.22.1 `RELEASE_OK 2.22.1 @ e2badf31 slot=green`；`/api/health` 返回 `2.22.1`，当日 Nginx 5xx=0。
- **字号实测（1440×1000 与 390×844 真实登录）**：`/studio`、`/me?tab=creator`、`/reading-groups`、`/admin`、`/messages`、首页的可视文本最小字号均为 12px，`font-size < 12px` 的文本节点计数为 0；桌面端 `overflowX=-15`（滚动条），手机端 `/studio`、`/me?tab=creator`、`/reading-groups`、`/messages` 均为 `overflowX=0`。
- **工作台**：线上真实数据 4 篇稿件，环图渲染 2 个有值分段（已公开 2 / 50%，待修改 2 / 50%），圆心默认「4 全部稿件」，悬停图例切换为「2 待修改 · 50%」；桌面与手机图例均可点击。
- **我的空间**：`/me?tab=creator` 的「创作数据」默认 `aria-expanded=true`，指标卡、30 天趋势线 `.trend-svg`、来源环图 `.traffic-donut` 均存在；桌面与手机截图确认无重复标题、无计数换行。
- **阅读小组**：真实创建私密临时小组 → 绑定作品 #232 → 更新进度 40% → `role="img"` 读屏名称「平均共读进度 40%」→ 桌面与手机详情均显示环形进度与成员 1 / 共读书目 1 / 组内讨论 0 → 站内确认框解散；重复创建的临时小组已全部清理，`我的小组` 最终为空。验收脚本已删除。
- **后台图表**：`/admin` 3 个 canvas 图表正常渲染，坐标轴与数值标签字号 12px、全局 tooltip 13px；截图确认亮色可读。
- **截图归档**：`/home/user/Doubao/chats/38460749624144642/ux-2220/`（`desktop-studio-2221.png`、`desktop-studio-workflow-2221.png`、`desktop-me-creator-2221.png`、`desktop-me-creator-analytics-2221.png`、`desktop-reading-groups-detail-2221.png`、`desktop-reading-groups-after-cleanup.png`、`desktop-admin-charts.png`、`desktop-home.png`、`mobile-studio-2221.png`、`mobile-studio-workflow-2221.png`、`mobile-me-creator-analytics-2221.png`、`mobile-reading-groups-detail-2221.png`、`mobile-messages.png` 及 `report.json` / `report-2221.json`）。


## 九、PR #85 融合：六部一院、内容编辑与每日科研五条（v2.23.0）

PR #85（Jerry-306mse）只新增了需求文档，基线是 v2.12.0；本次在主线 v2.22.1 上逐项核对并落地，保留现有六栏目、路由、品牌和新闻编辑能力，不覆盖已发布内容。

### 1. 六部一院导航
- 恢复 `/departments` 与 `/departments/$slug` 独立机构页：在 `lib/departments.ts` 补直属「特别科学院」（`SPECIAL_ACADEMY` / `institutionBySlug` / `isDepartment`），新增 `components/departments/institution-pages.tsx`，删除 `sec6/moved.ts` 与旧重定向并更新 `lib/places.ts`、站点入口和 `access.ts` 海外只读白名单。
- 桌面顶栏「下属机构」下拉与手机抽屉「下属机构」分组同步列出六部与特别科学院；支持方向键、Esc 关闭并恢复焦点、`?lang=en` 英文名称、暗色主题，手机 390px 无横向溢出。特别科学院是单独分组，不挤占六部序列。

### 2. 未来展望与「每日科研五条」
- 后端新增 `perspective` 模块与迁移 `178_perspective_posts`：`perspective_posts`（`kind=daily|article`、日期唯一约束、草稿/发布状态、`revision` 乐观锁、发布快照 `published_payload`）与 `perspective_post_revisions`（修订快照），公开接口只读已发布快照；管理接口覆盖列表、创建、编辑、发布、撤回、版本历史与恢复，写权限仅站点管理员并带租户边界。
- 公开页面：`/perspectives` 在原有栏目头下展示每日五条；`/perspectives/daily` 日期归档、`/perspectives/daily/$date` 期次详情、`/perspectives/articles` 文章归档、`/perspectives/articles/$slug` 文章详情；空态显示「第一期正在准备中」，管理员看到「写第一期」。
- 后台 `/studio/perspectives`：列表/新建、默认五条最多十条、增删与上下移（含 Alt+↑/↓）、1.2 秒防抖自动保存、手动保存、预览、发布、发布后修改只更新工作草稿并提示、更新公开版本、撤回确认、版本历史与恢复；日期重复返回已有期次提示；来源链接仅接受 http/https；已发布日期锁定；409 冲突保留本地输入并可重新载入最新版本或另存新草稿（每日五条另存为普通文章草稿）。首次保存成功后将 URL 规范化为 `?edit=<id>`，刷新仍可回到同一草稿。
- 前端测试：新增 `sec6/perspectives/types.test.ts` 6 项，并修复 `section-routes.test.tsx` 因 `/perspectives` 改为布局路由导致的旧用例失效（改挂索引路由）。

### 3. 新闻来源追溯
- 迁移 178 为 `news_stories` 增加 `source_url`/`source_label`；后端 schema/路由全链路校验 http(s)；后台新闻表单增加来源链接、来源名称与内联错误；公开新闻详情页显示来源外链。原有共享新闻工作台、本机草稿导入、发布撤回与冲突处理保持不变。

### 4. 质疑交锋澄清与修订
- `standing` 新增 `clarified`（需公开来源），新增独立 `retraction_reason` 字段（撤稿必填）；新增管理员 `POST /api/studio/inquiries/{id}/edit`，修订题录、观察、位置、证据、论文信息、来源、分类、撤稿理由与修订说明，乐观锁冲突校验，写 `edit` 与必要的 `standing` 公开条目而不改历史。
- 公开详情页把管理员修订表单移出 310px 侧栏改为页面底部全宽卡片，修复字段竖排/输入框过窄；公开来源若是 http(s) 链接渲染为外链；StandingForm 与 Decision 的 React key 前缀分离消除重复 key；撤稿理由在证据区显示。

### 5. 旧未来展望迁移工具
- 新增 `ops/migrate-perspective-articles.py` 与 `ops/perspectives-legacy-manifest.json`：只处理显式冻结 ID 清单，默认 dry-run，`--apply` 前生成 JSON 备份并写 `audit_logs` 批次，重复执行幂等，`--rollback <batch>` 校验后续修改冲突并恢复；因生产 `/perspectives` 由分类启发式推导、没有独立旧集合，清单保持为空，未对生产执行迁移，待维护者核对真实旧稿 ID 后再运行。

### 6. 本地真实交互与截图验收
- 本地真实后端 + SQLite + Vite（桌面 1440×1000、手机 390×844、亮/暗色）巡检发现并修复以下真实缺陷：`/perspectives/*` 子路由被父路由吞掉、加载态 `<p>` 嵌 `<div>` 引发 hydration 报错、旧空态与新首页冲突、返回链接对比度不足、手机后台第 6 个 tab 换行、新闻来源 URL 输入框无样式、质疑管理员修订表单过窄、同页 React key 重复、冲突/新建按钮悬停文字与底色同色（对比度不足）。
- 真实交互脚本 27 项全部通过：重复日期打开已有期次、新建日刊/文章自动保存落库并规范化 URL、非法来源链接内联拦截、预览只读态、发布公开、公开页读取、已发布修改只改工作草稿并显示提示、更新公开版本、版本历史与恢复只改工作草稿、撤回后公开 404、并发冲突提示并保留本地文字、另存新草稿、新闻非法来源拦截、质疑管理员修订追加公开条目、撤稿理由必填与按钮启用。仅记录到预期中的 409 控制台网络日志，无页面异常。
- 截图归档：`/home/user/Doubao/chats/38460749624144642/ux-2230/`（本地 `r2-*`、`r4-*`、`r5-*`、`r6-*`，线上 `online-2230-*`）。

### 7. 验证与生产发布
- 后端：全量 `uv run pytest -q` 为 **1614 passed / 16 skipped**；新增的迁移 178 真实 SQLite upgrade/downgrade 集成测试通过；`uv run ruff check .` 与 `uv run mypy app`（449 源文件）通过；前端关联后端文件 26 passed / 2 skipped（定向复跑）。
- 前端：`npm run typecheck`、`npx eslint src --max-warnings=0`、`npm run build` 通过；`npx vitest run` 为 **146 files / 733 tests passed**。
- 发布：三端 main 同步到 `3b2c21b2`（v2.23.0）；`RELEASE_OK 2.23.0 @ 3b2c21b2 slot=blue`，线上 `/api/health` 返回 `2.23.0`，`/opt/rubbish-app/RELEASE` 的 `static_asset=/assets/index-Bhbn30VR.js`，生产 Alembic 已从 `177_fk_rls_followup` 升到 `178_perspective_posts (head)`。
- 线上匿名/管理员实测：`/api/perspective-issues` 与 `/api/perspective-articles` 返回 200（当前真实为空 `{"items":[],"total":0}`），匿名 `/api/studio/perspectives` 返回 401；`/departments` 显示「六部一院」与 7 个机构入口；`/departments/academy` 正常；管理员 `/perspectives` 显示「第一期正在准备中」与「写第一期」；`/studio/perspectives` 列表与新建日刊编辑器正常（默认 5 条）；`/perspectives/daily` 空态正常；手机 `/departments`、`/perspectives` 无横向溢出；发布后 Nginx 5xx=0，线上巡检无 page error、无意外 API 4xx/5xx。未在生产创建测试数据。

## 十、未来展望与六部一院体验深化（v2.24.0）

本轮在 2.23.0 的基础功能上，以「读者打开页面能看到什么、编辑部每天怎么用、手机窄屏是否被裁切」为标准，重做未来展望公开页、工作台编辑器与六部一院细节，并用真实本地后端 + SQLite + Vite 逐页截图复核。

### 1. 未来展望公开页
- 每日五条详情新增阅读进度条（顶部细线 + `progressbar` 语义）、阅读时长与字数（按正文实际字数估算）、本期条目目录滚动高亮；目录点击与 `#persp-item-N` 深链共用同一滚动逻辑，滚动到底部选中最后一条，高亮与 `scroll-margin-top: 92px` 对齐（此前用 `IntersectionObserver` + 负 `rootMargin` 会滞后一条）。
- 日期统一为 `formatDay`：中文「2027年1月2日」、英文「2 January 2027」，不再出现 `2027/1/2`；首页最新期、侧栏三篇最新文章、近期期次、往期归档、文章归档与详情均补齐加载与空态。
- 往期归档按月份分组（2027 年 1 月 / 2026 年 12 月），搜索、清除按钮（本地化 `aria-label`：清除搜索）、月份 chips 与空态；文章归档为两列卡片并支持搜索。
- 文章正文解析为结构块：`##` 二级标题、`###` 三级标题、`>` 引文、段落与列表，首段首字下沉（实测 `float:left`、49.3px）；文末列出相关展望文章（另外两篇已发布文章），无相关文章时不渲染空区。

### 2. 未来展望编辑部工作台
- 列表页：统计卡（全部 8 / 已发布 6 / 待完善 2，最近更新统一「2027年1月2日」）、每日科研五条与普通文章页签计数（4 / 4）、标题摘要日期搜索、状态筛选（全部 / 已发布 / 草稿）；日刊按日期倒序（2027-01-02 草稿 → 2027-01-01 → 2026-12-31 → 2026-12-30），普通文章按更新时间倒序。
- 编辑器：编辑 / 并排实时预览 / 完整预览三态切换；逐条折叠与拖拽排序（保留 Alt+↑/↓ 键盘排序）；发布准备度清单（日期、至少一条完整条目、字段完整、来源链接格式）与条目统计（已填写 / 完整 / 总条目）；保存状态实时显示「有未保存更改」→「已保存 HH:MM」，`Ctrl/⌘+S` 真实落库，`Ctrl/⌘+Shift+P` 返回编辑；离开前自动保存（`flushThen`）；版本历史显示各版差异、支持单版展开预览。
- 上下文保持：列表打开编辑器时携带 `kind`，从文章编辑器返回列表保留「普通文章」页签（`/studio/perspectives?kind=article`），文章另存/冲突打开同样带 `kind`；新建文章首次保存后 URL 规范化为 `?edit=<id>&kind=article`。
- 手机端：列表、编辑器与预览均 390px 无横向溢出；窄屏隐藏「并排」按钮，只保留「编辑 / 预览」，预览提示同时告知可点「编辑」返回。

### 3. 六部一院
- 目录 `/departments`：新增可交互研究星图（六节点、悬停或键盘切换右侧部门面板、点击进入详情）、目录搜索过滤（搜「外勤」仅剩 1 张卡）、手机端隐藏星图改用可横向滚动的部门 chips 并同步面板；顶部概览用真实公开数据（六部 6、下属机构 18、直属研究院 1、公开档案 20）。
- 部门详情 `/departments/$slug`：下属机构分布条与可读图例（`人类行为观察站 2 · 67%`、`未解决问题登记处 1 · 33%`，点击分段或单位卡同步筛选档案与讨论，筛选结果写入计数与空态）；公开档案支持标题摘要作者搜索、按最新/阅读最多/标题排序、清除筛选与空态；讨论按当前单位同步过滤。
- 特别科学院 `/departments/academy`：职责、公开研究项目空态、六部近期公开档案 6 张真实卡片（真实封面与阅读数据）与「从六部进入」六个入口；修复全页截图中卡片动效未完成导致的残影问题（改为滚动到卡片区后取视口截图验证）。
- 分类修复：`lib/departments.ts` 的 `unitOfWork` 原先用 `/未解|问题|登记|悬案|疑问|谜题/` 匹配全文，摘要中出现「本文围绕该问题」即被误归「未解决问题登记处」；收窄为 `/未解|悬案|疑问|谜题|登记|问题清单/`，并增加 2 条回归断言（摘要含「该问题」的普通田野调查归人类行为观察站；标题含「未解」归未解决问题登记处）。

### 4. 真实 bug 与体验修复
- **手机日刊详情裁切（严重）**：390px 下 `.persp-detail-layout.has-outline` 的 `grid-template-columns: 1fr` 被子项最小内容宽度撑成 833px，`.persp-daily-view` 宽 760px，标题、摘要、评论在右边界被裁切，且因外层 `overflow-x: clip` 使 `documentElement.scrollWidth` 检查漏报。修复为 `grid-template-columns: minmax(0, 1fr)` 并给子项 `min-width: 0`；复测 `.persp-page / .persp-detail-layout / .persp-daily-view` 均为 343px，文档 375px，无裁切元素。
- 工作台列表日期格式（`2027/1/2`）、文章编辑后丢失原页签、预览提示在手机提到不可用的快捷键、分布条在图例缺失时无法对应机构、移动端预览截图滚到中段等问题一并修复。
- 验收脚本本身的两处误判（未先点「全部收起」测全部展开；重复标题相同值未产生脏状态）改为先用唯一新标题并调用后端接口核对 revision 与顺序，未修改产品逻辑。

### 5. 验证
- 静态检查：`npx tsc -b --noEmit`、`npm run lint -- --max-warnings=0`、`npm run build` 全部通过；`npx vitest run src/lib/__tests__/departments.test.ts src/sec6/perspectives/types.test.ts` 为 **2 files / 16 tests passed**（departments 5、perspectives types 11）。
- 本地真实后端验收（SQLite `/tmp/si6_2240.db`，种子：3 期已发布日刊、1 期草稿、3 篇已发布文章、1 篇草稿文章、20 份公开档案、8 条讨论；桌面 1440×1000、手机 390×844、亮/暗色）：
  - 公开页：首页最新期 5 条、侧栏 3 篇文章；日刊目录 5 项、进度条 100%、阅读元信息「约 2 分钟读完 · 446 字」、目录第 4 条与深链 `#persp-item-4` 高亮均为「04 开放同行评议能否提升论文可信度」；归档 2 个月分组 3 期、搜索「量子」1 篇、12 月筛选 2 篇；文章详情 3 个 `##`、1 个 `###`、1 段引文、首字下沉、2 篇相关文章；六部星图 6 节点悬停切换至超自然分部、搜索「外勤」1 张卡；外勤管理部 3 份档案（人类行为观察站 2 / 67%、未解决问题登记处 1 / 33%），点击后档案 3→1、讨论 3→1、`aria-pressed=true`、图例高亮；科学院近期档案 6 张；所有检查 `overflowX=0`、裁切 0、`errors=[]`。
  - 工作台：统计「全部 8 / 已发布 6 / 待完善 2」「最近更新 2027年1月2日」，日刊行按日期倒序；全部收起后展开从 0→5；并排预览两列 476px + 458px 且标题输入实时更新；修改标题后显示「有未保存更改」，`Ctrl+S` 后显示「已保存 00:44」且后端 title 更新、revision 3→4；拖拽首条到第 2 条后顺序交换并显示「有未保存更改」，保存后后端顺序持久化、revision 5；完整预览 5 条且 `Ctrl+Shift+P` 返回编辑；返回列表保留日刊页签并看到新标题；文章草稿编辑后直接返回自动保存、URL 为 `?kind=article` 且「普通文章」页签保持选中；文章预览 1 个标题块；手机列表 / 编辑器 / 预览均 `overflowX=0`、裁切 0，预览模式 `.persp-daily-view` 可见，`errors=[]`。
- 截图与报告：`/home/user/Doubao/chats/38460749624144642/ux-2240/`（`public-report.json`、`admin-report.json`、`desktop-*.png`、`mobile-*-clean.png` / `mobile-perspective-daily-fixed*.png`、`desktop-academy-recent.png` 等）。

### 6. 生产发布与线上真实验收（v2.24.0）
- 发布：`bash ops/release.sh --skip-frontend` 退出 0，`RELEASE_OK 2.24.0 @ de0b816f slot=green`；线上 `/api/health` 返回 `{"status":"ok","version":"2.24.0"}`，首页引用 `/assets/index-BRjz0J9C.js`，`/opt/rubbish-app/RELEASE` 记录 `version=2.24.0`、`commit=de0b816f...`、`deployed_at=2027-01-01T17:02:37+00:00`、`slot=green`；本轮无新迁移，Alembic 仍为 `178_perspective_posts (head)`。三端 main 同步到 `de0b816f`（代码/版本/CHANGELOG/审计文档第五章）。
- 线上真实数据（只读巡检，不新增或修改生产数据）：`/api/perspective-issues` 返回 1 期已发布日刊（id=1，`2027-01-01`，标题「每日科研五条」，5 条，revision 8）；`/api/perspective-articles` 为空。管理员用真实账号登录后只查看列表、打开已有期次编辑/预览，不保存、不发布。
- 线上匿名巡检（1440×1000、390×844；`online-report.json`，`errors=[]`）：
  - `/perspectives`：最新期「每日科研五条」、5 条、日期「2027年1月1日 · 星期五」；`/perspectives/daily/2027-01-01`：目录 5 项、条目 5 条、阅读元信息「约 5 分钟读完 · 1602 字」；点击目录第 4 条后 hash `#persp-item-4`，高亮「04 大豆蛋白含量和营养品质，能否不以含油量为代价？」，直接打开深链高亮一致；滚动到底部进度 `aria-valuenow=100`（instant 到底实测）。
  - `/perspectives/daily`：归档 1 个月份分组「2027 年 1 月 · 1 期」、1 张期次卡；`/perspectives/articles`：空态「还没有公开的展望文章」。
  - `/departments`：6 张部门卡、6 个星图节点、概览「六部 6 / 下属机构 18 / 直属研究院 1 / 公开档案 303」，悬停第 4 节点面板切至超自然分部；`/departments/field`：9 份公开档案、1 个分布分段与图例「人类行为观察站 63 100%」、6 个话题；`/departments/academy`：近期档案 6 张。
  - 手机端：日刊详情 `.persp-page / .persp-detail-layout / .persp-daily-view` 均为 343px（视口内容宽 375px），无裁切；`/departments`、`/departments/field`、工作台列表/编辑器/预览均无横向溢出与裁切元素。
- 线上管理员巡检：`/studio/perspectives` 统计「全部稿件 1（日刊 1 · 文章 0）/ 已发布 1 / 待完善草稿 0 / 最近更新 2027年1月1日」，1 行、日期「2027年1月1日 · 星期五」；打开期次 1 编辑器：发布准备 `4/4`、5 条、标题「每日科研五条」、状态「已保存」；预览态 5 条，提示「这里只是预览，公开页面会在点击发布后更新。点「编辑」或按 Ctrl/⌘+Shift+P 返回。」；手机端列表、编辑器与预览同样通过且 `.persp-daily-view` 可见。
- 线上截图：`/home/user/Doubao/chats/38460749624144642/ux-2240/online-2240-*.png`（桌面 8 张、手机 6 张，覆盖首页、日刊、深链、归档、文章空态、部门目录/详情/科学院、工作台列表/编辑器/预览等）。
- 说明：生产当前没有已发布展望文章，因此文章详情结构块、首字下沉与相关文章无法在线上截图，仍以本地真实后端验收数据为准；未为线上验收在生产创建测试文章。

## 十一、登录续期误报与误退登录：生产日志归因与并发修复（v2.24.2）

用户反馈「有人发消息后一直报错」「每次更新后刷新会报不能登录/被退出登录」。本轮先读取线上 Nginx 访问日志（`/www/wwwlogs/rubbish.argjiemi.cn.log` 与 `.log.1`）、`journalctl -u rubbish-app-green` 与前端源码，按证据归因后再修复，不再靠猜测。

> 合入说明：本轮修复开发期间 GitHub 社区已先发布 v2.24.1（入口脚本失败恢复、未来展望 JSON 字段修正与 Playwright 测试更新），已先将其合入主线并保留其条目，本轮登录修复随 v2.24.2 发布。

### 1. 生产日志归因
- 1/2 00:00 UTC 起：2616×200、1599×204、6×499（全部为 telemetry）、6×201、4×404（旧路径 `/submissions/pending`、`/sections/arts-review`、`/policies`、`/ipfs/...`，当前前端与后端均无引用，是外部旧链接或爬虫）、2×401（同一用户在 `/studio/review?tab=board` 的 `sanctions/me/active` 与 `notifications/unread-count` 先 401，随后 refresh 200 重试成功）。无 5xx。
- 1/1 全天：12741×200、3401×204、81×401、19×404、19×499、16×429、16×201、2×408、1×403、1×444。无 5xx。
- `nginx_error.log` 仅有历史 SSL 握手 bot 记录；应用 journal 无 traceback、无 5xx；访问日志里没有任何 `/api/dm` 请求或私信/通知接口的 5xx。**结论：不是站内私信后端故障，也不能证明「发消息的人」操作有错；是站点自身的会话续期缺陷让正常访问者看到报错或被登出。**
- 直接故障证据：1/1 18:24:32 UTC，用户 `117.129.46.30` 在 `/studio/review?tab=board`，`GET /api/notifications/unread-count` 401、`GET /api/sanctions/me/active` 401，页面其余接口 200，随后 `POST /api/auth/refresh` 返回 403；后端 journal 同步记录 `csrf_rejected has_cookie=True has_header=True method=POST path=/api/auth/refresh`。cookie 与请求头都存在但不一致，不是缺 cookie。
- 其他 refresh 失败：1/1 14:31:21 refresh 499 → 14:31:22 refresh 401（用户从 `/studio` 被送 `/login?redirect=%2Fstudio`）；14:32:36/43、14:38:59/14:39:07、14:43:20（408）、14:45:21（同一秒两次 401）、15:24:11/12（112.224.195.42 同一秒两次 401）、17:15:14 均有 refresh 401；发布窗口 17:02 UTC 之后到 18:24 仍有 403 与 401。

### 2. 根因
1. **CSRF cookie 并发签发竞态**：`apps/backend/app/middleware/csrf.py` 只在安全 GET/HEAD/OPTIONS 响应里补 `csrf` cookie，POST `/auth/login` 的响应不设它；且无 cookie 时每个并发响应各自 `secrets.token_urlsafe(32)`，多个 `Set-Cookie` 互相覆盖。用户刚登录或冷启动时，页面并行的首批 GET 可能各自生成不同的 csrf，随后 refresh 读取的 `X-CSRF-Token` 与浏览器最终 cookie 不一致即 403。旧会话在部署后没有 csrf cookie 时也会遇到同一竞态。
2. **refresh token 单次使用与多标签竞争**：`/api/auth/refresh` 先把旧 JTI 加入 denylist 并轮换 cookie；多个标签页/并行请求同时拿着同一个旧 refresh cookie 时，只有一个成功，另一个 401 `Refresh token has been revoked`。前端 `renewToken` 对 refresh 401 直接 `logout()`，而 `logout()` 通过 `BroadcastChannel('rubbish-auth')` 广播，其他标签收到后清本地会话——一个标签失败把所有标签登录状态都清掉。另外 `/auth/refresh` 的 denylist 初次检查发生在取得 `SELECT ... FOR UPDATE` 行锁之前，并发落败者存在漏过复查窗口的风险。
3. **冷启动探测与 403 永久短路**：匿名访客没有 refresh cookie 时也会 `POST /auth/refresh`，旧行为被 CSRF 中间件 403 拦截；前端 `bootstrapSession` 对 401/403 都设置 `nextBootstrapAt=Infinity`，一次 403 后整个页面生命周期不再尝试 cookie 恢复。
4. **401-before-refresh 噪声**：`ModerationNotice` 与 `useUnreadCount` 在 `isAuthenticated`（有 access token）时立即请求，15 分钟过期的 access token 会先产生 401 再触发 refresh，最终多数 200，但在 refresh 失败时会被放大成诊断弹窗/登出。

### 3. 修复
- **CSRF 令牌确定性派生**：新增 `apps/backend/app/core/csrf.py`，`csrf_token_for(seed)` 用 `HMAC-SHA256(secret_key, "rubbish-csrf:" + seed)` 生成不可伪造的 double-submit 值。`_issue_tokens`（覆盖密码登录、2FA、邮箱验证码登录等全部签发路径）在设置 refresh cookie 的同时设置 `csrf` cookie（seed = 新 refresh token）；`oidc.py` 与 `webauthn.py` 的会话签发同步补上。刷新时若请求已有 `csrf` cookie 则保持原值不轮换；若缺失则由 `_issue_tokens` 补发。
- **安全 GET 缺 cookie 时按会话种子签发**：`_request_seed` 优先取 `Authorization: Bearer ...` 头，其次取 refresh cookie（`/api/auth/*` 请求可见）。同一会话的并发冷启动 GET 得到同一个 token，不再互相覆盖；匿名请求仍用随机 token。`_ensure_csrf_cookie` 在 content-type 为 HTML/JSON 的响应上生效，静态资源不受影响。
- **中间件放行匿名 refresh 并自愈 403**：`POST /api/auth/refresh` 请求不带 refresh cookie 时直接放行到路由返回 204（没有可被 CSRF 利用的会话凭据）；带 refresh cookie 但 header/cookie 缺失或不匹配时仍返回 403，同时用 `_issue_csrf_for(request, response)` 下发由当前会话确定的 `csrf` cookie，同源 SPA 读取新值重试一次即可成功；并发失败请求得到同一个确定值，不会再次互相覆盖。
- **refresh 行锁后复查 denylist**：在 `refresh` 取得用户行锁并完成 token_version/rtv 校验后，再次 `denylist.is_denied(token_jti)`；被抢先消费的并行请求稳定返回 401 `Refresh token has been revoked`，不再可能重复签发两套 token。
- **前端跨标签互斥与有界重试**：`renewToken` 用 `navigator.locks.request('rubbish-auth-refresh', ...)` 串行化同源多标签刷新；不支持 Web Locks 时退化为 `postRefreshWithRetry`：对 401/403 最多再尝试 2 次（退避 120ms / 300ms），每次重新读取 `csrfHeaders()`（新 csrf）并让浏览器带上已轮换的 refresh cookie；重试前检查 `sessionVersion` 与 `token`，退出或切换账号后立刻停止，不消费新账号 cookie；总失败后仍按原逻辑登出并回到 `/login?redirect=...`。
- **冷启动不再永久短路**：`bootstrapSession` 仅对 401 设 `nextBootstrapAt=Infinity`；403 仅冷却 5 秒，之后仍可恢复。练习模块 `apps/frontend/src/practice/lib/ai/rubbish-sync.ts` 的 `refreshToken` 同步加入 401/403 一次重试。

### 4. 回归测试
- 后端新增 6 个测试：`test_login_sets_csrf_cookie_with_session`（登录同时下发双 cookie、后续安全 GET 不轮换、refresh 成功且不重发 csrf）、`test_anonymous_refresh_is_not_blocked_by_csrf`（匿名 refresh 204）、`test_csrf_rejection_reissues_cookie_so_retry_heals`（403 补发后重试 200）、`test_mismatched_csrf_reissues_deterministic_cookie`（同一会话两次并发失败派生同一 token，重试 200）、`test_parallel_cold_gets_issue_same_csrf_for_same_bearer`（同一 bearer 的并行冷启动 GET 得到同一 csrf）、`test_refresh_rechecks_denylist_after_row_lock`（预检查漏过、行锁后复查命中 → 401 且不写 denylist）。
- 前端 `src/lib/__tests__/session-isolation.test.ts` 新增 `refresh resilience` 5 项：401 后重试成功、403 后重试成功、三标签连续轮换 401→401→200 成功、3 次均 401 才登出、冷启动 403 冷却 5 秒后可恢复。

### 5. 本地验证
- 后端：`pytest` 定向 `tests/test_auth.py tests/test_csrf_and_revoke.py tests/test_oidc.py tests/test_webauthn*.py tests/test_hardening_defaults.py` → **75 passed**；合并 GitHub 社区 v2.24.1 后连同 `tests/test_perspective.py`、`tests/test_inquiry.py` 复跑 → **87 passed / 1 skipped**；`ruff check .` 全仓通过；`mypy app`（450 源文件）无问题。
- 前端：`npx tsc -b`、改动文件 ESLint `--max-warnings=0` 通过；全量 `npx vitest run src/lib/__tests__` → **57 files / 324 tests passed**；`npm run build` 在生产发布脚本中执行。
- 本地真实后端 + SQLite + Vite + Playwright（脚本 `ux-2241/auth-e2e.cjs`、`csrf-retry-e2e.cjs`，结果 `ux-2241/auth-report.json`、`csrf-retry-report.json`）：
  - 登录响应 Set-Cookie 同时包含 `rubbish_refresh` 与 `csrf`；`afterLoginCookies=[csrf, rubbish_refresh]`。
  - 清除 csrf cookie 并把本地 token 改为失效串后打开 `/studio/review?tab=board`：`/auth/me` 401 → refresh 200 → `/auth/me` 200，页面停留在 `/studio/review?tab=board`，`problemDialog=false`，token 已替换（截图 `02-csrf-healed-studio.png`）。
  - 篡改首个 refresh 请求的 `X-CSRF-Token` 模拟真实竞态：请求序列 `GET /auth/me 401 → POST /auth/refresh 403 → POST /auth/refresh 200 → GET /auth/me 200`，停留在 `/studio/review?tab=board`，无异常弹窗，双 cookie 正常，token 已替换（截图 `09-csrf-tampered-retry.png`）。
  - 双标签（Web Locks 可用）同时带失效 token 打开 `/studio`：两页 refresh 均 200，均停留 `/studio`，无异常弹窗。
  - 双标签（脚本强制 `navigator.locks=undefined` 模拟旧浏览器/WebView）：两页均停留 `/studio`、无异常弹窗；首轮运行时一页出现 `POST /auth/refresh 401 → 200` 重试成功，合并社区提交后的复跑两页直接 200（该轮未触发重叠，401/403 重试路径由前端单测固定覆盖）。
  - 匿名访问 `/` 与 `/studio`：仅 `POST /auth/refresh 204`，最终跳转 `/login?redirect=%2Fstudio`，无异常弹窗、无 console/page error；仅保留 `csrf` cookie。
  - 无 refresh cookie + 失效本地 token 的真实会话结束：跳转 `/login?redirect=%2Fstudio`，无 5xx、无异常弹窗。
- 截图归档：`/home/user/Doubao/chats/38460749624144642/ux-2241/`（`01-after-login.png`、`02-csrf-healed-studio.png`、`03-tab1.png`、`04-tab2.png`、`05-fallback-tab1.png`、`06-fallback-tab2.png`、`07-anonymous-login.png`、`08-expired-session.png`、`09-csrf-tampered-retry.png`）。

### 6. 生产发布与线上真实验收（v2.24.2）
- 合并与发布：先将 GitHub 社区 v2.24.1（`accde27b`，含入口脚本失败恢复、未来展望 JSON 字段修正与 Playwright 测试更新）无冲突合入主线并保留其功能；随后版本升至 2.24.2。三端 main 同步到 `7285b98a6b04aeaa8fb9dd158bacd0f5cc857c19`；`bash ops/release.sh --skip-frontend` 退出 0，`RELEASE_OK 2.24.2 @ 7285b98a6b04aeaa8fb9dd158bacd0f5cc857c19 slot=green`。`/api/health` 返回 `{"status":"ok","version":"2.24.2"}`；`/opt/rubbish-app/RELEASE` 为 `version=2.24.2`、`deployed_at=2027-01-02T05:41:16+00:00`、`static_asset=/assets/index-qTl5QDaI.js`、`slot=green`；本轮无新迁移（Alembic 仍为 178 head）。
- 线上真实浏览器验收（`ux-2241/prod-auth-e2e.cjs`，报告 `ux-2241/prod-auth-report.json`；只做登录/刷新/只读页面访问，不新增或修改生产数据）：
  - 匿名冷启动：`/` 与 `/studio` 仅各发一次 `POST /api/auth/refresh 204`，最终跳转 `/login?redirect=%2Fstudio`，无异常弹窗、无 console/page error，仅保留 `csrf` cookie（截图 `prod-01-anonymous-login.png`）。
  - 管理员真实账号登录：`POST /api/auth/login 200`，响应 `Set-Cookie` 同时包含 `rubbish_refresh` 与 `csrf`，落地 cookie 为 `[csrf, rubbish_refresh]`（截图 `prod-02-after-login.png`）。
  - 线上复现原故障路径：脚本拦截并篡改首个 refresh 的 `X-CSRF-Token`（等价于生产日志中 `has_cookie=True has_header=True` 的竞态），把本地 token 置为失效串后打开 `/studio/review?tab=board`；实测序列 `GET /api/auth/me 401 → POST /api/auth/refresh 403 → POST /api/auth/refresh 200 → GET /api/auth/me 200 → unread-count 200 → sanctions/me/active 200`，页面停留在 `/studio/review?tab=board` 并显示真实互评列表，无异常弹窗，token 已替换，双 cookie 正常（截图 `prod-03-csrf-healed-review.png`）。
  - 双标签并发刷新（Web Locks 可用）：两页同时带失效 token 进入 `/studio`，各发生一次 `GET /api/auth/me 401 → POST /api/auth/refresh 200 → GET /api/auth/me 200 → unread-count 200 → sanctions/me/active 200`，两页均停留 `/studio` 并正常显示真实工作台数据，无异常弹窗、无 page error（截图 `prod-04-tab1.png`、`prod-05-tab2.png`）。
- 发布后日志复核（2027-01-02 05:41 UTC 起验收窗口）：Nginx API 请求共 64×200、15×204、3×401、1×403、0×5xx；3 次 401 均为验收脚本注入失效 token 的 `/api/auth/me`，1 次 403 为脚本篡改 CSRF 头触发的自愈前响应，随后同一页面 refresh/me 均 200、unread-count 与 sanctions 均 200；journal 除该预期 `csrf_rejected` 外无 traceback/error/exception。对比 1/1 全天 81×401 与 2×同秒 refresh 401、以及 1/1 18:24 的 csrf 403，修复后登录态不再被广播清除。


## 十二、专家视角全功能缺陷审计与修复（v2.25.0–v2.25.4）

用户要求本轮不要以“测试通过、接口跑通”为验收标准，而是以专家评测指标检查各功能部分：真实用户能否完成核心任务、失败后能否恢复、移动端是否可用、文字是否可读、交互控件是否有名称、页面是否稳定快速、整体是否值得信任。结论：**2.25.0 审计确认 5 类真实用户缺陷并修复，随后 2.25.1–2.25.4 补齐 4 处字号覆盖残留；当前 2.25.4 在 50 个匿名路由快速巡检、29 个管理员路由巡检、错误注入与移动端检查中通过，仍保留若干未覆盖/下一轮事项（见第 3 节，不宣称零缺陷）。**

### 1. 审计范围与方法

- 方式：对生产 `https://rubbish.argjiemi.cn` 做只读真实巡检（不新增、不修改、不删除生产数据），结合前端/后端源码定位；Playwright Chromium headless，桌面 1440×900、手机 390×844；匿名访问与管理员 `bigbad` 真实登录两套身份。
- 覆盖：50 个匿名路由（含首页、六部一院、作品库与 3 篇真实作品、论坛列表/帖子、搜索、未来展望/日刊/归档/文章、书库/永乐大典详情与阅读器、刷题、学术助手门禁、工具/档案/图谱、登录/注册/恢复账号、用户主页等）；29 个登录态路由（消息、我、工作台各页、互评板、编辑台、新闻、未来展望后台、创作台、阅读小组、后台管理、经济、系统、申诉、月度报告、书库、质疑、用户、搜索、恢复账号等）。
- 专项：通过 `page.route` 对 `/api/perspective-issues` 与 `/api/perspective-articles` 注入 500 验证分区错误与重试；以 450ms 间隔快速连翻 50 路由验证限流；对可见文本扫描 `<12px`；扫描未命名按钮/链接/输入框；390px 宽检查横向溢出；采集 console/page error 与 Nginx/journal 日志。
- 归档：`/home/user/Doubao/chats/38460749624144642/audit-2250/`（`verify-2250.json`、`verify-2254.json`、`crawl-anon2250-desktop.json`、`crawl-anon-desktop-2254.json`、`crawl-admin-desktop.json`、`verify-2250.cjs`、`verify-2250b.cjs`、`verify-2254.cjs` 与 `shots/2250-*.png`、`shots/2252-*.png`、`shots/2254-*.png` 等）；认证回归在 `ux-2241/prod-auth-e2e.cjs` 与 `prod-auth-report.json`。

### 2. 已确认问题与修复

| 级别 | 问题 | 真实用户影响 | 修复 | 线上/本地验证 |
| --- | --- | --- | --- | --- |
| P0 | 1024–1536px 登录态顶栏重叠（`/write` 最明显） | 品牌链接挤到工具区与账号区，文字叠在一起 | `sec6.css` 改为 `<1600px` 隐藏 `.brand-links`，`≥1600px` 隐藏 `.more-narrow`；关于我们/平台指南在窄桌面收进“更多”菜单 | 1024/1280/1366/1440/1536/1600 登录态 `/write` 均无重叠，品牌区到工具区间距 68/118/115/185/276/118px；1440 菜单含 About us/Platform guidelines，1600 顶栏直接展示 |
| P1 | 全局限流读写共用 120/分/IP，`/api/auth/refresh` 仅 30/分 | 快速翻页或校园网 NAT 共享出口会 429；refresh 429 还会弹“登录续期暂未完成”误报 | `RateLimitMiddleware` 读写分桶（GET/HEAD 走 `_read` 桶默认 600/分，写走 `_global`）；refresh 提到 120/分；前端对 Retry-After≤2s 的 429 有界退避重试，冷启动短 429 重试一次，仍 429 标题改“请求过于频繁，请稍后再试”且不清登录态 | 改前快速连翻约 25 页即 429；改后 50 路由 450ms 间隔全部 200；`pytest tests/test_rate_limit.py` 10 passed；refresh 重试单测通过 |
| P1 | 未来展望单边接口失败被伪装成空态 | `/api/perspective-issues` 失败时显示“第一期正在准备中/暂无文章”且无重试，用户以为没有内容 | `PerspectiveFront` 拆分 `issuesUnavailable`/`articlesUnavailable`/`bothFailed`；单边失败各自显示错误+重试，另一侧照常展示 | 注入 500：仅 issues 失败显示 `Daily issues could not be loaded.` + `Try again`，不再出现“第一期正在准备中”，取消拦截点击重试恢复；仅 articles 失败保留最新期卡，侧栏显示 `Essays could not be loaded.` + 重试，不显示“No essays published yet”，重试恢复 |
| P1 | 刷题「考研数学一」目标混入 408 计组第 12 周 | 考研数学一用户被安排计算机组成原理任务，路线错误 | `practice/data/goals.ts` 改为仅高数 1–5 周、线代 6–8 周、概率 9–11 周，`durationWeeks: 11` | 线上 `/practice/goal/kaoyan-math` h1「考研数学一」，仅高等数学/线性代数/概率论与数理统计，`has408=false`，文案「11 周 3 个阶段 60 题」 |
| P2 | 全站 CSS 大量 8–11.9px 信息性小字 | 老年用户、手机用户与正常桌面阅读吃力 | 批量将 CSS 中 8–11.9px、0.62–0.69rem 信息性字号提到 12px / 0.75rem（421 处，覆盖 practice/styles/raw 后运行 `scripts/scope-practice-css.mjs` 重新生成各样式表） | `/practice`、`/departments`、`/books`、`/`、`/perspectives` 手机、`/toolbox/academic` 均为 0 个 `<12px` |
| P2 | 后台公告管理编辑/删除图标按钮无名称 | 读屏用户无法分辨按钮作用，也不便于 hover 提示 | `announcements.tsx` 增加动态 `aria-label`/`title`（`编辑公告：标题`、`删除公告：标题`） | 线上 `/admin/content` 2 个编辑、2 个删除按钮，未命名控件 `unlabeled=0` |
| P2 | 2.25.0 后残留字号：正文文献上标/脚注回跳/参考文献回跳、论坛勋章、404 与门禁页脚、启动页品牌字 | 个别页面仍能看到 11–11.52px 小字 | 2.25.1 `.md-cite`/`.md-footnote-back`/`.md-ref-back` 改 12px（回跳按钮 `min-height:24px; padding:0 2px`）、`.medal-small` 0.72→0.75rem；2.25.2 服务端 `seo.py` 的 `.nf-rule`/`.boot-brand` 11→12px、`mainland_gate.py` 的 `.kicker` 10→12px 与 `.foot` 11→12px；2.25.3 `.md-cite` 选择器全局化；2.25.4 把高优先级 `.markdown-body p a[href^='#ref'], .markdown-body p sup.ref-mark` 的 `0.72em` 显式改为 12px | 2.25.4 实测 `/catalog/355` 桌面+手机 0 个 `<12px`，`/forum`、`/forum/62`、`/series` 均 0；`test_spa_404_static.py` 6 passed |

补充说明：2.25.3 初次修复 `.md-cite` 后验证仍为 11.52px，继续查匹配规则发现 `.markdown-body p a[href^='#ref']` 优先级 0,3,2 高于 `.md-cite`（0,1,0），故 2.25.4 才真正生效；这体现了“改完必须回线上复测”的必要性，未把构建通过当作修复完成。

### 3. 关键验收数据（v2.25.0 与最终 v2.25.4）

- **匿名 50 路由快速巡检**：2.25.0 以 450ms 间隔连翻 50 路由全部 200，无 429、无横向溢出、无 page error；2.25.4 复跑 `crawl-anon-desktop-2254.json` 同样 50/50 全部 200、`overflowX=false`、无 API 4xx/5xx 与页面错误；仅 `/catalog/351` 公式内 4 个 KaTeX 下标脚本节点（`mtext`/`mord mtight` 的 `\text{meta}`，11.76px）低于 12px，属于公式下标排版，不纳入正文可读性修复。
- **管理员 29 路由巡检**：`crawl-admin-desktop.json` 全部 200、无横向溢出、未命名控件 0、坏图 0；唯一异常为旧书签 `/series` 的 404（当前前端无此链接，属外部旧地址），其 404 页脚小字已在 2.25.2 修复，2.25.4 复测 `/series` `tinyCount=0`。
- **移动端 390px**：匿名 `/practice`、`/departments`、`/books`、`/`、`/catalog/355` 均 `scrollWidth=390`、无横向溢出；2.25.4 `/catalog/355` 手机 `tinyCount=0`、无溢出，截图 `shots/2254-catalog-mobile.png`。
- **错误恢复**：未来展望 issues/articles 单边 500 注入、错误文案、独立重试与恢复结果见上表；`/forum` 等列表失败会同时出现内联错误与全局诊断弹窗（重复反馈，见第 4 节未修项）。
- **认证回归**：2.25.0 上重跑 `prod-auth-e2e.cjs` 通过：匿名 `/studio` 仅 refresh 204×2 后跳 `/login?redirect=%2Fstudio`、无诊断弹窗；篡改 CSRF 路径 `me 401 → refresh 403 → refresh 200 → me 200` 停留 `/studio/review?tab=board`、`problemDialog=false`、token 已替换；双标签各 `me 401 → refresh 200 → me 200` 留在 `/studio`。2.25.1–2.25.4 未修改认证代码。
- **静态检查**：2.25.0 后端 `ruff check .` 通过、`mypy app` 450 源文件通过、`pytest tests/test_rate_limit.py` 10 passed；前端 `npx tsc -b`、改动文件 ESLint `--max-warnings=0`、`vitest run src/lib/__tests__ tests/api.test.ts` 58 files / 354 tests passed、`npm run build` 通过。2.25.4 前端 `npx tsc -b`、`npm run build` 通过；本轮后端仅改内联样式，`test_spa_404_static.py` 6 passed、`ruff check` 通过。
- **未覆盖（如实披露）**：普通注册用户的发帖/回复/评论/阅读小组/私信/投稿等写流程因生产只读红线未实操；后端未跑全量 pytest（仅定向限流与 SPA 404 测试）；前端未跑所有 `tests/`（仅 `src/lib/__tests__` 与 `tests/api.test.ts`）；后台仅扫 29 个路由页面，未逐一提交后台表单动作；`/messages` 与 `/perspectives` 冷启动曾分别测得 9.2s/7.5s（复测 1.36s/2.23s，归因首次懒加载 chunk，未做预加载优化）。
- **仍存在的体验改进项（下一轮优先级）**：① `/write` 手机首屏发布按钮约在 y=1643（两屏以下），未做吸底保存/发布栏；② 列表失败时内联错误与全局诊断弹窗重复反馈；③ 部分内联链接/正文引文触控目标高度 <32px；④ 首屏懒加载 chunk 的预加载/骨架优化；⑤ 普通用户写流程与后台动作需要专门测试账号或预发环境补测。
- **发布记录**：2.25.0 `cb622e68` slot=blue，`deployed_at=2027-01-02T06:36:10+00:00`，`static_asset=/assets/index-DlOpp_fF.js`；2.25.1 `ea3464e5` slot=green，`deployed_at=2027-01-02T06:50:15+00:00`，`static_asset=/assets/index-CeIjGlw3.js`；2.25.2 `db6c49ae` slot=blue；2.25.3 `37564314` slot=green；2.25.4 `019ccd2b` slot=blue，`deployed_at=2027-01-02T07:16:46+00:00`，`static_asset=/assets/index-BK8Zem7C.js`。各版本均三端 main 同步、`ops/release.sh --skip-frontend` 返回 `RELEASE_OK`，2.25.4 `/api/health` 返回 `{"status":"ok","version":"2.25.4"}`。本文档随后单独提交（不改变代码版本）。
