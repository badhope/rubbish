# 运维自动化

本目录提供 SI6 自托管部署常用的运维脚本。脚本中的路径、服务名和容量参数按默认单机部署编写；生产环境的主机地址、域名、账号、密钥与备份目的地应放在本机环境变量或私有配置中，不要写进代码仓库。

| 脚本 | 频率 | 作用 |
|---|---|---|
| `site-health.sh` | 每 5 分钟 | 检查 HTTP 入口、`/api/health`、公开资源、备份新鲜度、磁盘占用与依赖服务状态 |
| `site-refresh.sh` | 每日 04:10 | 预热首页、内容库、合集、发现、论坛与公开 API 页面 |
| `db-backup.sh` | 手动/参考 | 打包数据库、上传目录与配置，校验完成后落盘并按保留策略清理 |
| `rubbish-backup.sh` | 每日定时 | 生成数据库、上传目录与配置归档，作为本机备份主副本 |
| `backup-verify.sh` | 每周定时 | 在临时数据库恢复最新备份并核对关键表行数，完成后清理临时库 |
| `resolve-host.sh` | 公共 | 解析 SSH 目标：`HOST` / `RUBBISH_RELEASE_HOST` / 本机私有 `rubbish-release.env`，公开仓不保存生产主机地址 |
| `release.sh` | 手动 | 构建前端并在备用槽暂存同一提交，验证通过后切换流量 |
| `deploy-zero.sh` | 由 `release.sh` 调用 | 使用隔离的虚拟环境执行数据库迁移并检查备用槽 |
| `deploy-static.sh` | 手动 | 在匹配版本与提交的源码目录中通过 `release.sh` 切换构建产物 |
| `rollback.sh` | 手动 | 将流量切回上一完整槽，并更新发布记录 |
| `set-version.sh` | 手动 | 同步根版本号到后端与前端包元数据 |
| `dkim-setup.sh` | 一次性 | 从本机私钥导出公钥并打印 DNS TXT 记录，可选写入环境配置 |
| `offsite-backup.sh` | 每日定时 | 通过 `rclone` 将数据库与上传目录复制到远端；未配置时明确跳过 |
| `content-export.sh` | 手动 | 导出已发表内容的公开快照，发现邮箱或内部标识即中止 |
| `prune-telemetry.sh` | 每日定时 | 按保留期限清理匿名访问与产品事件数据 |
| `install-automation.sh` | 一次性 | 将健康检查与预热脚本安装到系统目录并幂等写入定时任务 |
| `install-logrotate.py` | 按需 | 预览本站日志轮转配置，识别已有独立规则，使用系统解析器校验 |

## 日志轮转

在部署机上单独执行 `sudo python3 ops/install-logrotate.py --group deploy` 预览（按实际服务组调整）。预览会继承系统主配置中的全局设置（包括 Ubuntu 的轮转用户组），只用本站的两份规则替换标准目录引用做解析，不运行定时任务。已有 `rubbish-ops` 规则明确接管的日志延续原周期，其余日志仍每日轮转，保留 14 份。确认后追加 `--apply` 可单独安装本站规则，不需要重装 cron。安装会校验完整配置，失败时恢复原文件。遇到自定义规则请人工核验。最后运行 `sudo logrotate --debug /etc/logrotate.conf`，下次定时执行后检查 `logrotate.service` 的结果。无需强制切割或重启网站。

## 配置约定

- 发布/运维脚本默认不写死生产主机地址与账号：优先读环境变量 `HOST`（或 `RUBBISH_RELEASE_HOST`），否则读本机 `~/.config/rubbish-release.env` / `/etc/rubbish-release.env` 中的 `HOST=user@host`；两者都没有时脚本会报 `HOST_NOT_SET` 退出。

- 异地复制在脚本同目录的 `offsite.env` 中配置 `RCLONE_REMOTE`；未配置时任务记录 `SKIP`，不会伪装成已备份。
- 加密异地备份通过 `BACKUP_REMOTE` 或本机远端配置文件指定目标 Git 仓库；加密密钥只保存在服务器本机，不入库。
- 代码、部署脚本与通用文档只维护在公开仓；生产 `.env`、nginx、systemd、cron 等私有配置与数据库快照走加密备份。服务器本地默认只保留最近 2 套完整批次（`RUBBISH_BACKUP_KEEP_SETS`），配置归档不包含运维脚本。
- 备份保留天数可用 `BACKUP_MAX_AGE_HOURS` 调整。上传目录体积较大时按需拆分或使用对象存储通道。
- 令牌吊销使用 `RUBBISH_REDIS_URL` 配置共享 Redis；生产多进程部署建议启用，Redis 不可用时吊销接口按失败关闭处理。
- 发版前先跑备份与恢复演练；回滚不执行反向数据库迁移，涉及不兼容变更时需先恢复数据库兼容性。
- 安卓安装包通过版本化路径发布，发布前运行 `ops/verify-android-apk.py` 校验签名、包名与版本，签名材料只保存在离线安全位置。
