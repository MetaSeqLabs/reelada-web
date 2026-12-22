# External dependencies

Express is MIT; the npm lock includes MIT, ISC and BSD-3-Clause packages. Preserve upstream notices if redistributing them. Install Node.js 22.13+, yt-dlp, FFmpeg and ffprobe independently. YouTube requests specify the current Node executable as a JS runtime. None of these tools are bundled. Review exact build licenses before redistributing binaries. Site names indicate compatibility only.

# 外部依赖

本源码包不分发 node_modules、媒体工具、桌面版、扩展或官方品牌图像。依赖仍按各自许可证提供，不能将整个依赖树标为 AGPL。

- Express：MIT，版本及间接依赖见 package-lock.json；本锁文件的第三方许可包含 MIT、ISC、BSD-3-Clause。npm ci 安装后请查阅各包附带的 LICENSE。再分发时保留相应版权及许可通知。
- [Node.js](https://nodejs.org/)、[yt-dlp](https://github.com/yt-dlp/yt-dlp#licensing)、[FFmpeg / ffprobe](https://ffmpeg.org/legal.html) 由用户独立安装。不同构建的许可可能不同。如计划分发二进制或镜像，请先核查具体构建、源码和通知义务。

YouTube 解析和下载会通过 --js-runtimes 传入运行本服务的 Node.js 可执行文件路径。请使用可信的 Node.js 22.13+、yt-dlp 和 FFmpeg（含 ffprobe）；不随包安装浏览器插件或桌面版的可选 bgutil 工具。网页仅支持公开链接，不接收浏览器登录会话。
