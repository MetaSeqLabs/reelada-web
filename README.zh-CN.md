# Reelada Web · 影达社区版

[English](README.md) · 本地源码已封版，尚未发布。© 2026 MetaSeq Labs

**1.1.0-dev.6 · 2026-12-22 · 源码预览版**。本版加强语言包、源码供给及版本一致性检查。通过页面顶部菜单切换语言。支持简体中文、繁體中文、English、日本語、한국어、Deutsch、Français、Español、Português (Brasil)、Русский，可跟随系统。仅保存你有权保存且平台允许下载的内容。

单机、单用户的本地网页工具。粘贴有权保存的公开视频链接，选择可用清晰度（最高 2160p），由本机下载、合并并检查 MP4。可尝试 YouTube、Instagram、X/Twitter、Pornhub。平台限制、地区、内容和工具版本会影响可用性。没有音轨时会提示，不会自动补音。无需桌面版、账号服务或浏览器扩展。不支持登录态导入、远程节点和公共托管。

## 快速开始

在受信任的个人电脑上运行，建议 macOS、Node.js 22.13+ 和 npm。需另装新版 yt-dlp、FFmpeg（含同目录 ffprobe）；macOS 可用 `brew install yt-dlp ffmpeg`。检查 `node -v`、`yt-dlp --version`、`ffmpeg -version`、`ffprobe -version`。YouTube 可能需要工具发布方提供的额外 JS 支持。

```sh
npm ci --ignore-scripts
npm test
npm start
```

打开 http://127.0.0.1:18474/ （使用此 IP，不用 localhost）。输出在运行服务的用户的 Downloads 文件夹；不要把服务转发到外网。Ctrl+C 停止。刷新同一标签页可恢复现有任务的进度查询，重启服务不会恢复任务。没有清晰度时先更新工具并检查来源是否公开；格式失效时重新解析。

可选配置：REELADA_DOWNLOAD_DIR 指向自选输出目录（放在项目之外）；PORT 指定空闲的非特权端口；YT_DLP_BIN、FFMPEG_BIN 指向可信的可执行文件绝对路径；REELADA_CONCURRENT_FRAGMENTS 控制分片并发（默认 8，范围 1–16）。服务会查找 Homebrew 常用位置；yt-dlp 也可由 PATH 提供。Linux 请确认 ffmpeg 与 ffprobe 在 /usr/bin 或显式指定 FFmpeg 路径。

## 许可与贡献

2026-12-22 社区版变更：独立依赖、移除桌面工具路径和扩展会话、限制回环访问、替换品牌图标并提供源码入口。自有代码使用 [AGPL-3.0-only](LICENSE)，依赖见 [第三方说明](THIRD_PARTY.md)。不包含官方 Logo 或商标授权。贡献者应确认有权按相同许可提交修改并附测试。不要提交下载记录、凭据或媒体。

启动时固定页面和源码快照，修改后请重启。页脚“下载本版源码”返回 JSON，键为项目相对路径，值为 UTF-8 文件全文；在空目录按这些路径还原后按上述步骤运行。只使用可信来源，勿将任意 JSON 解包到磁盘。修改版须同步更新 server.mjs 的 sourceFiles 清单、版本、修改说明与对应源码，保留许可和通知。详见 [安全说明](SECURITY.md)。

[Contribute / 贡献](CONTRIBUTING.md) · [Conduct / 行为](CODE_OF_CONDUCT.md) · [Security / 安全](SECURITY.md) · [Copyright / 版权](COPYRIGHT.md) · [Brand / 品牌](TRADEMARKS.md) · [Dependencies / 依赖](THIRD_PARTY.md) · [Changes / 更新](CHANGELOG.md)
