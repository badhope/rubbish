# Rubbish 项目基线

> 版本：1.41.7（2026-12-12）
> 仓库：`badhope/rubbish`，主分支 `main`
> 生产入口：`https://rubbish.argjiemi.cn`

这份文档只记录当前可验证的事实。功能是否上线，以生产健康接口和页面验收为准；不以代码存在、测试通过或提交记录代替上线状态。

## 一、产品定位

Rubbish 是自托管的公开写作与主题交流社区。长文进入内容库，短讨论进入主题论坛，工具与免费资源进入工具库；不提供学术评价，也不出具职称、学分、学历等机构证明。

## 二、生产状态

| 项目 | 当前口径 |
|---|---|
| 前端 | 纯静态，发布到 `/opt/rubbish-app/slot-static`；入口 `https://rubbish.argjiemi.cn` |
| 后端 | 蓝绿双槽，`ops/deploy-zero.sh` 切流；健康接口 `/api/health` 返回当前版本 |
| 当前生产 | `1.41.7`，`active=green`（8081，2026-12-12 发布后），迁移 `126_toolbox_android_033`（2026-12-12 验收） |
| 主机 | Ubuntu 24.04 LTS；Python 3.12.3；前端为预构建静态文件 |
| 数据库 | PostgreSQL 17 系列；迁移从 `001` 到 `126_toolbox_android_033` |
| 搜索 | Meilisearch 1.59.0（systemd 本机服务）；不可用时回退数据库检索 |
| 发信 | SMTP 账号池；主账号 `info@rubbishasci.cn` 认证失败时自动切到备用账号，注册验证码仍可送达 |
| 权限 | 租户隔离 + RLS；管理员/编辑/互评/作者角色链 |
| 工具库 | 197 条：免费资源 89、查文献 38、写作与工具 29、数据 23、课程 15、客户端 3 |

生产验收以当前 active 槽健康、`/api/health` 版本号、关键页面可打开为准。

搜索收录入口：`/robots.txt`、`/sitemap.xml`、`/feed.xml`、`/feed.atom`、`/llms.txt`、`/ai.txt`、`/opensearch.xml`、`/browserconfig.xml`；首页已带百度 HTML 标签验证 `codeva-Eg1a92YhCj` 与 Google 标签验证 `c2hOadWo4T8httEHUI7jrs4n64_joDCr1rw751U64ig`。sitemap 当前 597 个 URL，其中 289 篇公开作品、32 个公开论坛主题、198 个工具库页面（197 条在用条目）；`/forum/{id}`、`/u/{username}` 各自生成标题、描述、canonical；讨论帖使用 `DiscussionForumPosting`，问题帖使用 `QAPage`，作者页使用 `ProfilePage`，作品页使用 `Article`。Bing、360、搜狗、神马仍需各自控制台签发 token 后验证。

## 三、当前信息架构

### 阅读与内容库

- `/`：首页与最新研究
- `/catalog`：内容库，按 `paper / essay` 赛道筛选
- `/works/$id`：作品详情、引用、下载与关联讨论
- `/issues`：合集与书单，`?tab=reader` 为公开书单
- `/search`：全文检索，失败时自动回退
- `/tags`、`/collections`、`/discover`：标签、合集、发现
- `/series/$id`：公开系列页，按作者顺序读；登录读者可订阅更新，作者新增公开作品时发站内通知
- `/me?tab=library&section=following`：关注与订阅，新增“我订阅的系列”标签，可打开系列或取消订阅
- `/workbench`：创作台首屏，含阅读、收藏、回应、关注者、访问趋势、来源占比、完读率、待办与系列表现

### 写作与评审

- `/submissions/new`：三步投稿向导（给稿 → 校对信息 → 预览并确认）；最后一步可预约公开时间，通过审稿后到点公开
- 作品类型由 `lib/submission-kinds.ts` 配置，当前为研究长文、荒诞写作、自由创作；新增赛道只加一条配置
- 封面按 10 个主题合集选图，也支持按学科自动配图；大图预览默认收起
- `/submissions`：我的投稿与状态；已通过且排期的稿件显示“已排期，将于 … 自动公开”
- `/review`：互评台、评审任务与编辑终决
- `/editor`：编辑工作台、分派、终决与内容整理

### 主题论坛

- `/forum`：版块树、主题列表、发帖与草稿；可按「全部 / 问题 / 讨论」筛选，问题支持「待回答」
- `/forum/$topicId`：讨论帖按时间楼层阅读；问题帖按「已采纳 → 质量分 → 时间」排回答，提问者可采纳一个顶层回答
- 问答复用主题/楼层：`forum_topics.kind` 区分 `discussion` / `question`，`answer_count` 只统计顶层回答，`accepted_reply_id` 指向被采纳回答
- 版块归属只认 `forum_topics.board_id`；`category` 冗余列已在迁移 093 删除
- 历史帖图片走只读 `GET /api/forum/images/{name}`，不再接受新上传

### 工具库与客户端

- `/toolbox`：查文献、免费资源、写作与工具、数据、课程、客户端六个分类；支持搜索、记录使用和关联讨论
- `/toolbox/$slug`：单条工具的用途、代价说明、同类推荐与讨论入口
- 免费资源只收公版、开放许可、官方免费额度和开源软件；破解、盗版书影音、共享账号不收录
- 客户端三条：Android 0.3.3（APK）、Windows 0.1.1（`set.exe`）、CLI 0.1.0（`.pyz`），下载入口在工具库详情页

### 个人与运营

- `/me`：个人主页、作品、收藏、通知、设置
- `/u/$username`：公开作者页
- `/admin`：成员、内容、举报、审核、运营与系统设置
- `/me?tab=points&section=growth`：成长记录、等级与身份说明；5 / 8 / 10 档解锁「铜线」「银线」「灯环」头像框，可在身份装扮切换
- `/status`：公开可用性状态

## 四、当前工程约束

- 后端入口在 `apps/backend/app`，HTTP 路由在 `interfaces/http`，领域规则在 `domain`，基础设施在 `core`。
- 前端为 Vite + React + TanStack Router；路由文件即页面，共享组件在 `components`，请求 hooks 在 `hooks/api`。
- 迁移只前进，不靠删历史迁移“整理”数据库；不可逆的数据修复在 `downgrade` 中明确说明。
- 旧接口、旧字段、旧入口不保留“仅旧客户端命中”的分支；历史内容必需的只读路径单独标注。
- 运行时：Node.js 26.14 LTS（Docker/CI 同版本）；Python 3.12 系列（有意锁定，升级见技术栈审计）。
- 前端：React 19.3.1、Vite 8.4.1、TanStack Router 1.171.0、TanStack Query 5.108.6、Tailwind CSS 4.3.5。
- 后端：FastAPI 0.165.2、Pydantic 2.14.4、SQLAlchemy 2.0.51、Alembic 1.20.1。
- 发布前至少跑后端全量测试、前端类型检查、ESLint、构建与前端单测。

## 五、版本与发布

版本采用 `MAJOR.MINOR.PATCH`：

| 位 | 什么时候动 |
|---|---|
| `MAJOR` | 公共协议、认证方式或数据模型发生外部不可兼容变化，且需要外部调用方迁移 |
| `MINOR` | 新增用户可见能力、阶段性体验重构、需要数据迁移的功能批次 |
| `PATCH` | 只修 bug、文案、样式或小范围兼容问题，不新增能力 |

规则：

1. 一个阶段至少升 `MINOR`，不允许几十个功能批次都挤在同一个 `1.20.x` 里只涨末位。
2. 同一批次只用一个版本号；代码、迁移、CHANGELOG、部署同批完成。
3. `VERSION`、`apps/backend/pyproject.toml`、`apps/backend/app/__init__.py`、`apps/backend/uv.lock`、`apps/frontend/package.json`、`apps/frontend/package-lock.json`、`CHANGELOG.md` 必须一致。

## 六、当前收尾结论

- 1.41.7：缩略图按文件头读尺寸，16MP 源图/8MP 输出上限，每进程最多同时解两张；统一 25MB 原图预检。
- 1.41.6：SMTP 535/认证失败按硬故障处理，主账号认证失败后停用一小时，验证码立即走备用账号；主账号仍需腾讯企业邮后台重置客户端专用密码。
- 1.41.5：修 1.41.4 的 1600 档封面误回退原图问题；PyMuPDF 按真实像素宽度判断，1920px 封面缩略到 1600×900。
- 1.41.4：头像/封面/论坛图按显示宽度取缓存缩略图；上传前浏览器压缩，手机原图上限放宽到 25MB；目录计数只取主键，收藏状态改单请求，工具库 GitHub 备用链接只对真实 Release 生成。
- 1.41.3：Android 0.3.3 修掉注册按钮在表单未填完时直接置灰的问题；工具库下载入口与安装说明同步到 0.3.3。
- 1.41.2：网页注册按钮改为始终可点，缺项在点击后按顺序提示；协议区标红，表单校验不再被全局问题弹窗拦截。
- 1.41.0–1.41.1：新增 Rubbish CLI 0.1.0 与 Windows 桌面版 0.1.1，工具库补齐官方客户端分类与下载入口。
- 1.39.0：工具库新增「免费资源」分类，先收 89 条能长期合法使用的入口；总条目增至 197。
- 生产已核对论坛 `board_id` 无空值、投稿状态无 `approved`、遗留垃圾表与 `review_scores` 均不存在。
