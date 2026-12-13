# Rubbish 安卓客户端

Android 8.0 及以上版本可使用。客户端使用 Kotlin 和 Jetpack Compose，默认配色为松绿。网页版和安卓版都连接 [Rubbish](https://rubbish.argjiemi.cn) 的同一套生产 API，使用同一个期刊账号。服务端决定作品的可见范围、用户角色、稿件状态和论坛权限。

## 手机里的入口

| 入口 | 可以完成的工作 |
| --- | --- |
| 文库 | 搜索、切换作品分类、看作者摘要、阅读正文、打开原件、分享定位到某一段的链接。自由创作的页边可以引用原文、提问并返回讨论。 |
| 论坛与工具库 | 检索帖子、回复、追问、收藏、关注和举报；发帖与回复可上传图片、插入表情，图片在正文内显示。工具详情保留官网返回的相关推荐顺序，可记录使用或发表关联讨论；官方客户端条目显示已安装版本、最新版本和下载/更新状态。 |
| 书架 | 「本机书架」按设备和账号保存作品索引。「云书单」和「最近阅读」与网站同步。云书单的加入和移除可针对具体作品操作。 |
| 我的 | 注册时在 App 内读取当前版本的协议。支持密码、邮箱验证码、两步验证、恢复码、重置密码、账号资料和消息设置。顶栏可切换中英文、配色，并显示未读通知角标。 |
| 投稿与审稿工作台 | 分步投稿、从系统文件选择器导入稿件、保存云草稿、改稿重投、查看版本和评审意见。审稿人可以接受或婉拒、阅读服务器提供的匿名稿件、依评分标准保存草稿、正式提交并补传附件。 |
| 编辑工作台 | 按阶段看待办、匹配和指派审稿人、初审、查看评审分歧、要求修改、作出有权限的裁决。 |
| 管理后台 | 按权限处理成员、举报、核验、卷期、兑换、站点设置、导出和审计。敏感操作提供确认，官网提供预检的操作在提交前调用相同的预检服务。 |

文字、表格和数学公式在设备原生绘制。原件可双指缩放，导出文件通过系统文件选择器保存。内容中的第三方网站交给系统浏览器。私有 API 请求和稿件下载使用期刊登录身份，下载地址跳转到文件存储时仅传递该地址。

## 登录与网站部署

App 使用 Android Keystore 加密会话。个人资料 GET 请求依次使用 20、40、60 秒的超时预算。写操作由用户确认，已经创建的稿件会保留其编号，以便文件或正文保存失败后继续。

Android 通行密钥使用系统 Credential Manager，需要 Android 9 或以上版本、兼容的凭据服务和官网域名关联。网站维护者部署本仓库的 `apps/frontend/public/.well-known/assetlinks.json`，并将后端的 `RUBBISH_WEBAUTHN_ANDROID_CERT_SHA256` 设置为官方 APK 的签名证书 SHA-256 后，`GET /api/capabilities` 才会向 App 开放这一入口。0.3.1 起生产站已配置该能力，证书指纹与新签名一致；0.3.2 与 0.3.3 沿用同一发布密钥，可直接覆盖升级。

正式站未启用第三方 OIDC。若将来启用外部身份提供方，发版前还需实现并验证其原生授权回跳。邮箱和密码登录直接使用同一个后端。

## 开发和验证

Android Studio 可直接打开本目录。命令行需要 JDK 17、Android SDK Platform 35、Build Tools 35.0.0 和项目内的 Gradle Wrapper。

~~~powershell
.\gradlew.bat :app:testDebugUnitTest :app:testReleaseUnitTest :app:lintRelease :app:assembleDebug :app:assembleRelease :app:assembleDebugAndroidTest
.\gradlew.bat :app:connectedDebugAndroidTest
~~~

[device_site_test.py](sync/device_site_test.py) 可让指定的模拟器通过仅限本机的 TLS 服务器连接仓库内的 FastAPI 测试实例。该用例创建临时 SQLite 数据库，带着作者、审稿人、编辑和管理员四个账号在同一后端走完整流程。双盲稿件读权限、评审草稿、正式评审、编辑矩阵和管理员预检均有实际接口断言。运行方法见脚本开头。没有请求临时服务器的常规设备测试使用本机拦截的测试数据。

网站的共享表单来自后端 OpenAPI，导航测试以实际前端路由文件为准。持续集成会标记新增网页路由、后端 API 路由和共享表单字段的变化，供开发者同步安卓界面。新增工作区操作时，更新 [operations.txt](sync/operations.txt) 和对应的原生交互测试。在完整仓库中运行以下检查。

~~~sh
cd apps/backend
uv run python ../android/sync/sync_contract.py --check
uv run python ../android/sync/sync_guides.py --check
uv run python ../android/sync/sync_routes.py --check
~~~

从 GitHub Release 安装正式签名 APK。0.2.0 和 0.3.0 已下架。0.3.1 起使用当前发布签名。旧签名用户请先保存本机草稿，再卸载旧版并安装当前版本；账号与云端作品不受影响，本机书架和登录会话会重建。0.3.2 起可在应用内单独开启后台未读提醒，并支持文库、论坛、书架、投稿四个桌面快捷方式；0.3.3 修掉了注册按钮在表单未填完时直接置灰的问题，改为点击后逐项提示缺什么；0.3.4 补上断网横幅与恢复提示、TalkBack 换页播报，以及按账号和主题保存、冷启动可恢复的论坛草稿。此后同一密钥签名的版本可覆盖升级。Android 源码包包含构建工程。运行网页版、后端和跨端联调时使用同一发布标签的完整仓库。公式排版引擎及字体的许可位于 [licenses](app/src/main/assets/licenses)。
