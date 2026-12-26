# SI6 / 科情六处：站点架构可运行原型（提案）

这是一个供维护者讨论的独立设计实验，不是 Rubbish 现行产品、正式改名或科研机构。现有生产代码与后端完全保留，正文新闻、帖子、研究方向均为示例。

## 打开原型

本目录的 si6-prototype.zip 包含完整可运行源码、八个 HTML 入口、样式、脚本、几何占位图及验证脚本。解压后在该目录运行：

    python3 -m http.server 8765 --directory dist

打开 http://localhost:8765/。不需要 npm 安装或网络依赖。运行 python3 verify.py 可验证页面与本地资源引用、JS 语法等；需要 Node.js。

## 建议架构

- 首页采用更具空间感的莫比乌斯粒子视觉：逐粒子响应鼠标局部牵引、阻尼回弹，而非全画面旋转。
- 新闻卡片加大，自适应左右自动往返滚播，提供上一条、下一条和暂停，尊重 reduced motion。
- 顶部大型下拉菜单分设内容栏目与下属机构；六个部门采用高校学院式二级站，包括机构概况、研究方向、下属单位、专题与动态。
- 整站支持中英文、日夜模式、键盘导航和断点布局；现有内容入口与部门目录互相可达。
- 所有示意图均为脚本绘制的几何占位素材，不是新闻现场摄影；版权示例沿用 Rubbish Pub。

## 与 Rubbish 现有系统的对应

| 设计原型 | 可选迁移方向 |
|---|---|
| 粒子与新闻滚播 | apps/frontend/src/components/home/home-immersive.tsx、src/routes/index.tsx；保留 usePublicReadAccess、GuestCover 和访问权限 |
| 双栏目导航与主题 | components/layout/AppShell.tsx、MobileAppShell.tsx、site-footer.tsx、现有 i18n 与主题机制 |
| 机构目录及部门详情 | routes/departments/index.tsx、routes/departments/$slug.tsx、components/departments/department-sections.tsx、lib/departments.ts |
| 内容栏目 | 作为编辑视图和导航分类，映射既有公开作品、社区、学术助手等，不修改生产分类和一级入口 |
| 隐私/可访问性 | 对接现有 routes/privacy.tsx、routes/accessibility.tsx；生产发布前由维护者审核 |

原型 investigations、intelligence 目录分别对应生产 special、machines；生产应保留现有 slug、文章 ID、分享链接、访客规则与 API 契约。此 PR 不改动 React/FastAPI 运行代码、构建、部署、数据库、真实用户数据或认证。localStorage 演示使用 si6_demo_ 命名空间，正式接入需继续使用 Rubbish 的认证与 API。

## 验证

独立原型在本地通过：8 个页面入口、本地静态资源引用、全部 JS 语法、11 份示意图、主题/语言共享命名空间校验。上游整套生产 CI 未运行。不建议未经维护者评审直接替换现有站点。
