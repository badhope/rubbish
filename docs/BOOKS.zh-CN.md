# 在线书库

书库是站方维护的「整本书」区域，首页入口 `/books`，书目详情 `/books/<slug>`。
它和作品目录、个人书单分开：

- **作品**：用户写的单篇内容，有投稿、互评与版本；
- **书库**：已经编排成书、可以从头读到尾的在线书，全部公开可读；
- **个人书单**：读者自己的阅读列表，在 `/issues?tab=reader`。

## 现有书目

| slug | 书名 | 阅读地址 | 来源 |
| --- | --- | --- | --- |
| `yongle-dadian` | 永乐大典 · 数字重刊 | `/book-reader/yongle-dadian/` | `github.com/badhope/yongle-dadian` @ `fc878d26` |

《永乐大典 · 数字重刊》是静态站点，构建产物放在
`apps/frontend/public/book-reader/yongle-dadian/`，随前端一起发布。后端会把
`/book-reader/<slug>/` 目录映射到它自己的 `index.html`，无尾斜杠时 307 补斜杠，
避免相对资源路径错层。

## 再收一本在线书

1. 把独立静态书页构建产物放进 `apps/frontend/public/book-reader/<slug>/`（入口必须是 `index.html`，资源用相对路径）；如果书已经在外部站点，也可以直接填外链。
2. 用主编账号在后台「内容 / 书库」新增书目，或调用 `POST /api/books/admin/items`：
   - `slug`：小写字母/数字/连字符，2–40 位；
   - `reader_url`：`/book-reader/<slug>/` 或 `https://...`；
   - `accent`：`jade` / `indigo` / `vermilion` / `ochre` / `ink`，决定 CSS 书封配色。
3. 书目会自动出现在 `/books`、全站导航、手机抽屉「常用」、`/more` 与站点地图里。
4. 如果新增了静态目录，确认后端 `spa_static_fallback` 能落到它：目录下有 `index.html` 即可，不需要额外加路由。
