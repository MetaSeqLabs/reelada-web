# Reelada Web

[简体中文](README.zh-CN.md) · **1.1.0-dev.6** · Frozen source preview · Not published · © 2026 MetaSeq Labs

Save public video links from YouTube, Instagram, X/Twitter or Pornhub on your own computer. Select an available quality up to 2160p. The server merges and checks the MP4 and warns about missing audio. No sign-in import, remote nodes or public hosting.

Only save content you have permission to download under the applicable service rules. Availability depends on the site and installed tools.

## Quick start

Use a trusted single-user computer with Node.js 22.13+ and npm. On macOS install the external tools with Homebrew; elsewhere install yt-dlp, ffmpeg and ffprobe separately.

```sh
brew install yt-dlp ffmpeg
npm ci --ignore-scripts
npm test
npm start
```

Open http://127.0.0.1:18474/ using the IP, not localhost. Files go to the server user’s Downloads directory. Stop with Ctrl+C. A same-tab refresh resumes tracking, but server restarts lose jobs. Update the media tools or analyze again if a format expires.

Set REELADA_DOWNLOAD_DIR outside the project, PORT to an unused unprivileged port, YT_DLP_BIN and FFMPEG_BIN to trusted absolute paths, and REELADA_CONCURRENT_FRAGMENTS to 1–16 (default 8). Keep ffprobe beside ffmpeg. Restart after edits. The footer offers this revision at /source.json as UTF-8 text keyed by relative paths. Restore only reviewed paths in an empty directory; never unpack untrusted JSON blindly.

The language menu at the top supports system preference and ten locales: English, 简体中文, 繁體中文, 日本語, 한국어, Deutsch, Français, Español, Português (Brasil), Русский.

## License and project guides

[AGPL-3.0-only](LICENSE). Keep the source offer aligned with the running revision.

[Contribute / 贡献](CONTRIBUTING.md) · [Conduct / 行为](CODE_OF_CONDUCT.md) · [Security / 安全](SECURITY.md) · [Copyright / 版权](COPYRIGHT.md) · [Brand / 品牌](TRADEMARKS.md) · [Dependencies / 依赖](THIRD_PARTY.md) · [Changes / 更新](CHANGELOG.md)
