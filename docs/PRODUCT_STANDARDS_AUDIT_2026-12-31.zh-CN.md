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
