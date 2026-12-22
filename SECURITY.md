# Security and privacy

Only the latest source preview is in scope for triage. There is no supported public release yet. Use Security → Report a vulnerability if enabled. Otherwise request a private contact without sharing details. Never post credentials, private links, recordings, raw logs or local paths. Share sanitized steps, version, impact and a synthetic example privately.

Use only on a trusted single-user machine. The loopback service has no local process authentication. Do not expose it via proxy or network. Thumbnails load from third parties. Analysis is cached up to 15 minutes, completed jobs about an hour, tracking state in session storage. Manage output and partial files yourself. The server snapshots allowlisted files at startup and rejects symlinks. Keep the tree private and unchanged during startup; restart after editing: keep them free of secrets and symlinks.

# 安全与隐私

目前仅对最新源码预览版进行问题分级，尚无正式支持的公开版本。请私下提供版本、影响、脱敏步骤和模拟案例。

只在可信的单用户机器使用。监听 IPv4 回环，浏览器提交必须同源且为 JSON。没有用户隔离或本地进程认证；不要在共享主机、反向代理或公网使用。仅下载有权保存的公开内容，遵守站点条款。公开仓库启用私密漏洞报告后，请在仓库 Security → Report a vulnerability 提交最小复现。若无入口，请先通过不含细节的 issue 请求建立私密渠道，不在公开 issue 提交凭据、私有链接、原始日志或媒体。

解析和下载会访问第三方站点，缩略图由浏览器直接加载。使用外部工具前检查其来源及更新。运行时忽略 yt-dlp 用户配置；不接收扩展 Cookie。解析结果最多缓存 15 分钟，任务在结束后约 1 小时清除；刷新恢复信息存于本标签页会话，下载文件及中断产生的临时文件由用户自行管理。

源码入口提供启动时读取的指定文件快照，启动时拒绝符号链接，不要将秘密写进源码或放置指向私人文件的符号链接。变更后重启服务。发布前逐项审阅导出内容、锁文件及依赖许可证，使用 npm audit 检查依赖。
