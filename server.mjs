import express from 'express';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, basename } from 'node:path';
import { mkdir, lstat, open } from 'node:fs/promises';
import { existsSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const execute = promisify(execFile);
const app = express();
// Keep legacy fields for existing clients; only known codes are rendered.
const messageCodes = new Map(Object.entries({
  "请求数据无效。": "web.invalidBody",
  "视频": "web.video",
  "解析失败": "web.parseFailed",
  "请输入有效的 X/Twitter、YouTube、Instagram 或 Pornhub 视频链接。": "web.badLink",
  "正在解析多个链接，请稍后重试。": "web.busy",
  "解析超时，请检查网络后重试。": "web.timeout",
  "没有找到可下载的视频格式（最高 4K），或音轨信息不完整。": "web.noFormat",
  "未找到 yt-dlp。请先安装：brew install yt-dlp": "web.missingTool",
  "该帖子没有可下载的视频媒体。请换一条包含公开视频的帖子链接。": "web.noVideo",
  "无法解析该视频。它可能不是公开视频、已被限制，或链接已失效。": "web.restricted",
  "无效链接。": "web.invalidLink",
  "画质信息已更新，请重新解析链接。": "web.stale",
  "需要安装 FFmpeg 和 ffprobe 才能合并并检查音视频。": "web.ffmpeg",
  "正在准备下载…": "web.prepare",
  "视频站点拒绝了下载请求（403）。请重新解析或选择其他清晰度。": "web.denied",
  "成片音视频检查未通过，请重新解析。": "web.verify",
  "下载或合并失败，请重新解析后再试。": "web.failed",
  "下载任务不存在或已过期。": "web.expired",
  "正在下载视频与音频…": "web.both",
  "正在下载无声视频…": "web.silent",
  "正在合并并检查音视频…": "web.merge",
  "正在检查无声视频…": "web.verifySilent",
  "正在下载音频…": "web.audio",
  "正在下载视频…": "web.stream",
  "已保存至下载目录": "web.savedTo",
  "无声视频已保存至下载目录": "web.silentTo",
  "无法读取本地资源。": "web.resource"
}));
app.use((req,res,next)=>{
  const json=res.json.bind(res);
  res.json=body=>{
    if(body?.error) body.errorCode=messageCodes.get(body.error)||'web.unavailable';
    if(body?.detail) body.detailCode=messageCodes.get(body.detail)||'web.downloading';
    return json(body);
  };
  next();
});
const PORT = Number(process.env.PORT || 18474);

const FFMPEG = resolveFfmpeg();
const INSPECTION_CACHE_TTL_MS = 15 * 60 * 1000;
export function outputDirectory(env = process.env) {
  return env.REELADA_DOWNLOAD_DIR ? resolve(env.REELADA_DOWNLOAD_DIR) : join(homedir(), 'Downloads');
}
const DOWNLOAD_DIRECTORY = outputDirectory();
const CONCURRENT_FRAGMENTS = Math.min(16, Math.max(1, Number.parseInt(process.env.REELADA_CONCURRENT_FRAGMENTS || '8', 10) || 8));
export class InspectionCache {
  #results = new Map();
  #pending = new Map();
  #active = 0;

  constructor({ capacity = 128, maxPending = 8, ttl = INSPECTION_CACHE_TTL_MS, now = Date.now } = {}) {
    Object.assign(this, { capacity, maxPending, ttl, now });
  }

  invalidate() {
    this.#results.clear();
    this.#pending.clear();
  }

  delete(url) { this.#results.delete(url); }

  get(url) {
    const cached = this.#results.get(url);
    if (!cached) return null;
    if (cached.expiresAt > this.now()) return cached.data;
    this.delete(url);
    return null;
  }

  prune() {
    const before = this.#results.size;
    const now = this.now();
    for (const [url, entry] of this.#results) {
      if (entry.expiresAt <= now) this.delete(url);
    }
    return before - this.#results.size;
  }

  async inspect(url, load) {
    const cached = this.get(url);
    if (cached) return { ...cached, cached:true };
    if (this.#pending.has(url)) return this.#pending.get(url);
    if (this.#active >= this.maxPending) throw new Error('INSPECT_BUSY');
    const task = load();
    this.#active++;
    this.#pending.set(url, task);
    try {
      const data = await task;
      // An earlier session may finish after a new inspection of the same URL.
      if (this.#pending.get(url) === task) {
        this.#results.set(url, {data, expiresAt:this.now() + this.ttl});
        if (this.#results.size > this.capacity) this.delete(this.#results.keys().next().value);
      }
      return data;
    } finally {
      this.#active--;
      if (this.#pending.get(url) === task) this.#pending.delete(url);
    }
  }
}

const inspectionCache = new InspectionCache();
setInterval(() => {
  inspectionCache.prune();
}, 60_000).unref();
const downloadJobs = new Map();

export function resolveYtDlp({ environment = process.env, exists = existsSync } = {}) {
  const candidates = [
    environment.YT_DLP_BIN,
    '/opt/homebrew/bin/yt-dlp',
    '/usr/local/bin/yt-dlp'
  ].filter(Boolean);
  return candidates.find((path) => exists(path)) || 'yt-dlp';
}

export function resolveFfmpeg({ environment = process.env, exists = existsSync } = {}) {
  const candidates = [
    environment.FFMPEG_BIN,
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg'
  ].filter(Boolean);
  return candidates.find((path) => exists(path)) || null;
}

app.disable('x-powered-by');
app.use((req, res, next) => {
  const host = '127.0.0.1:' + req.socket.localPort;
  const expected = 'http://' + host;
  const origin = req.get('origin');
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' https:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  });
  if (req.get('host') !== host || (origin !== undefined && origin !== expected)) return res.sendStatus(403);
  if (req.method === 'POST') {
    if (origin !== expected) return res.sendStatus(403);
    if (!req.is('application/json')) return res.sendStatus(415);
  }
  next();
});
app.use(express.json({limit:'16kb'}));
app.use((error, req, res, next) => {
  res.status(error.status === 413 ? 413 : 400).json({error:'请求数据无效。'});
});

// Never serve the project tree or take file paths from the request.
const sourceFiles = [
  "README.zh-CN.md",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "COPYRIGHT.md",
  "TRADEMARKS.md",
  "CHANGELOG.md",
  ".github/workflows/ci.yml",
  ".github/ISSUE_TEMPLATE/bug.md",
  ".github/ISSUE_TEMPLATE/feature.md",
  ".github/pull_request_template.md",
  ".github/dependabot.yml",
  ".gitignore",
  "LICENSE",
  "README.md",
  "SECURITY.md",
  "THIRD_PARTY.md",
  "package.json",
  "package-lock.json",
  "public/index.html",
  "public/styles.css",
  "public/app.js",
  "public/icon.svg",
  "public/i18n.js", "i18n.test.mjs", "public/locales/en.json", "public/locales/zh-Hans.json", "public/locales/zh-Hant.json", "public/locales/ja.json", "public/locales/ko.json", "public/locales/de.json", "public/locales/fr.json", "public/locales/es.json", "public/locales/pt-BR.json", "public/locales/ru.json",
  "server.mjs",
  "backend.test.mjs",
  "community.test.mjs",
  "server.test.mjs"
];
// Serve one revision, even when files change before the next restart.
const root = dirname(fileURLToPath(import.meta.url));
async function snapshotFile(file) {
  let path = root;
  for (const part of file.split('/')) {
    path = join(path, part);
    if ((await lstat(path)).isSymbolicLink()) throw new Error('Unsafe source: ' + file);
  }
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw new Error('Unsafe source: ' + file);
    return [file, await handle.readFile('utf8')];
  } finally {
    await handle.close();
  }
}
const snapshot = Object.freeze(Object.fromEntries(await Promise.all(sourceFiles.map(snapshotFile))));
app.get('/source.json', (req,res) => {
  res.attachment('reelada-web-source.json').json(snapshot);
});
app.get('/license', (req,res) => res.type('text/plain').send(snapshot.LICENSE));
for (const file of sourceFiles.filter(name => name.startsWith('public/'))) {
  const route = file === 'public/index.html' ? ['/', '/index.html'] : '/' + file.slice('public/'.length);
  app.get(route, (req,res) => res.type(file.slice(file.lastIndexOf('.'))).send(snapshot[file]));
}

export function validatePostUrl(value) {
  let url;
  try { url = new URL(String(value || '').trim()); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if ((host === 'x.com' || host === 'twitter.com' || host.endsWith('.twitter.com') || host.endsWith('.x.com')) && /\/(?:i\/web\/)?status\/\d+/.test(url.pathname)) return url.href;
  if ((host === 'youtube.com' || host.endsWith('.youtube.com')) && (/^\/watch/.test(url.pathname) && url.searchParams.has('v') || /^\/(shorts|live|embed)\//.test(url.pathname))) return url.href;
  if (host === 'youtu.be' && /^\/[\w-]+/.test(url.pathname)) return url.href;
  if ((host === 'instagram.com' || host.endsWith('.instagram.com')) && /^\/(reels?|p|tv)\/[\w-]+/.test(url.pathname)) return url.href;
  if ((host === 'pornhub.com' || host.endsWith('.pornhub.com')) &&
      ((url.pathname === '/view_video.php' && /^[\w-]+$/.test(url.searchParams.get('viewkey') || '')) ||
       /^\/embed\/[\w-]+/.test(url.pathname))) return url.href;
  return null;
}

// yt-dlp returns formats in increasing preference order. Keep its audio language ranking.
export function chooseFormat(formats) { return qualityOptions(formats)[0] ?? null; }

export function qualityOptions(formats = [], { allowSilent = false } = {}) {
  const usable = formats.filter(f => !f.has_drm && /^[\w.-]+$/.test(f.format_id || '') &&
    f.vcodec !== 'images' && f.ext !== 'mhtml' && f.protocol !== 'mhtml' && !/storyboard/i.test(f.format_note));
  // X may omit the codec on its named HLS audio renditions.
  const audio = usable.filter(f => f.vcodec === 'none' && f.acodec !== 'none' &&
    (f.acodec || (/^m3u8/.test(f.protocol) && /^hls-audio-/i.test(f.format_id) && /^Audio\b/i.test(f.format_note))));
  const track = audio.findLast(f => f.ext === 'm4a') || audio.at(-1);
  const videos = usable.filter(f => f.vcodec && f.vcodec !== 'none');
  // Missing codec details are not proof of silence when an audio rendition exists.
  const unresolvedAudio = usable.some(f => f.acodec !== 'none' &&
    (f.acodec || f.abr > 0 || f.asr > 0 || f.audio_channels > 0 ||
     /^(m4a|aac|opus|ogg|mp3|wav|flac)$/i.test(f.ext) || /\baudio\b/i.test(f.format_note)));
  const silent = allowSilent && !track && !unresolvedAudio && videos.every(f => f.acodec === 'none');
  const candidates = videos
    .map(f => ({ f, pixels: Math.min(f.width || Infinity, f.height || Infinity) }))
    .filter(({ f, pixels }) => pixels <= 2160 && (silent || track || (f.acodec && f.acodec !== 'none')))
    .reverse().sort((a, b) => b.pixels - a.pixels || (b.f.fps || 0) - (a.f.fps || 0)
      || Number(b.f.ext === 'mp4') - Number(a.f.ext === 'mp4'));
  const byHeight = new Map();
  for (const { f, pixels } of candidates) {
    if (byHeight.has(pixels)) continue;
    const split = !silent && (!f.acodec || f.acodec === 'none');
    const size = f.filesize || f.filesize_approx;
    const extra = split ? track.filesize || track.filesize_approx : 0;
    byHeight.set(pixels, { id: split ? f.format_id + '+' + track.format_id : f.format_id,
      label: pixels === 2160 ? '4K · 2160p' : pixels + 'p', height: pixels, audio: !silent,
      size: size && extra != null ? size + extra : null });
  }
  return [...byHeight.values()];
}

const common = ['--ignore-config', '--no-playlist', '--playlist-items', '1',
  '--js-runtimes', 'node:' + process.execPath, '--no-warnings'];

function silentReason(lines, id) {
  if (!id) return 'unknown';
  for (const line of lines) {
    if (line.length > 16777216 || !/^[\w+/]/.test(line)) continue;
    const body = Buffer.from(line,'base64').toString();
    if (!body.includes('should_mute_audio')) continue;
    const scripts = body.startsWith('{') ? [body] : Array.from(body.matchAll(/<script\b[^>]*>(.*?)<\/script>/gs), m=>m[1]);
    for (const script of scripts) {
      if (!script.includes('should_mute_audio')) continue;
      let root;
      try { root = JSON.parse(script); } catch { continue; }
      const stack = [root];
      while (stack.length) {
        const item = stack.pop();
        if (!item || typeof item !== 'object') continue;
        if ((item.code ?? item.shortcode) === id && item.has_audio === false) {
          const info = item.clips_metadata?.music_info?.music_consumption_info;
          const reason = info?.should_mute_audio_reason ?? '';
          if (info?.should_mute_audio === true && /licens|copyright|rights holder|版权/i.test(reason)) return 'copyright';
          if (info?.should_mute_audio === false && !reason) return 'originalSilent';
        }
        for (const child of Object.values(item)) if (child && typeof child === 'object') stack.push(child);
      }
    }
  }
  return 'unknown';
}

// Keep raw pages out of cache, logs and HTTP responses.
export function inspectOutput(stdout, instagram) {
  const lines = instagram ? stdout.split('\n') : [];
  const raw = JSON.parse(instagram ? lines.findLast(line=>line.startsWith('{')) : stdout);
  const info = raw.entries?.[0] || raw;
  const formats = qualityOptions(info.formats, { allowSilent:true });
  if (!formats.length || info.is_live) throw new Error('NO_MATCH');
  const audioNotice = formats[0].audio ? null : silentReason(lines, info.id);
  // Leave absent titles empty; only the client knows the display language.
  const title = typeof info.title === 'string' && info.title.trim() ? info.title : '';
  return {title, uploader:info.uploader || info.channel || '', thumbnail:info.thumbnail || '', duration:info.duration || 0, formats, audioNotice};
}

async function inspectVideo(url) {
  const instagram = /(^|\.)instagram\.com$/.test(new URL(url).hostname);
  const { stdout } = await runYtDlp([...common, ...(instagram ? ['--dump-pages','--no-quiet'] : []), '--socket-timeout', '8',
    '--extractor-retries', '1', '--retries', '1', '--dump-single-json', '--ignore-no-formats-error', url], { timeout:30000 });
  return inspectOutput(stdout, instagram);
}

export function siteTool(url, environment = process.env, exists = existsSync) {
  const host = new URL(url).hostname;
  if (!environment.YT_DLP_BIN && !/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) {
    const fast = ['/opt/homebrew/bin/yt-dlp','/usr/local/bin/yt-dlp'].find(p => exists(p));
    if (fast) return fast;
  }
  return resolveYtDlp({environment, exists});
}

function runYtDlp(args, options) { return runTool(siteTool(args.at(-1)), args, options); }

export function runTool(binary, args, { onData, timeout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { detached:Boolean(timeout), stdio: ['ignore', 'pipe', 'pipe'] });
    // Each inspection owns a process group, including the bundled launcher's worker.
    const timer = timeout && setTimeout(() => {
      // A launcher can exit before its workers close the inherited pipes.
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
      }
      child.stdout.destroy();
      child.stderr.destroy();
      reject(new Error('INSPECT_TIMEOUT'));
    }, timeout);
    child.once('close', () => clearTimeout(timer));
    let stdout = '';
    let stderr = '';
    child.on('error', (error) => reject(error));
    child.stdout.setEncoding('utf8').on('data', chunk => {
      // Inspection requires full JSON. Downloads only need the final output path.
      stdout = onData ? (stdout + chunk).slice(-65536) : stdout + chunk;
      onData?.(chunk);
    });
    child.stderr.setEncoding('utf8').on('data', chunk => {
      stderr = (stderr + chunk).slice(-65536);
      onData?.(chunk);
    });
    child.on('close', (code, signal) => timeout && signal === 'SIGKILL' ? reject(new Error('INSPECT_TIMEOUT')) : code === 0 ? resolve({ stdout, stderr }) : reject(Object.assign(new Error(stderr || '解析失败'), { code })));
  });
}

app.post('/api/inspect', async (req, res) => {
  const postUrl = validatePostUrl(req.body?.url);
  if (!postUrl) return res.status(400).json({ error: '请输入有效的 X/Twitter、YouTube、Instagram 或 Pornhub 视频链接。' });
  try {
    res.json(await inspectionCache.inspect(postUrl, () => inspectVideo(postUrl)));
  } catch (error) {
    if (error.message === 'INSPECT_BUSY') return res.status(429).json({error:'正在解析多个链接，请稍后重试。'});
    if (error.message === 'INSPECT_TIMEOUT' || /timed? out/i.test(error.message)) return res.status(504).json({error:'解析超时，请检查网络后重试。'});
    const missing = error.code === 'ENOENT';
    if (error.message === 'NO_MATCH') return res.status(422).json({ error: '没有找到可下载的视频格式（最高 4K），或音轨信息不完整。' });
    const noVideo = /No video could be found/i.test(error.message);
    res.status(missing ? 503 : 422).json({ error: missing ? '未找到 yt-dlp。请先安装：brew install yt-dlp' : noVideo ? '该帖子没有可下载的视频媒体。请换一条包含公开视频的帖子链接。' : '无法解析该视频。它可能不是公开视频、已被限制，或链接已失效。' });
  }
});

app.post('/api/download', async (req, res) => {
  const postUrl = validatePostUrl(req.body?.url);
  if (!postUrl) return res.status(400).json({ error: '无效链接。' });
  const selected = inspectionCache.get(postUrl)?.formats.find(item => item.id === req.body?.format);
  const videoFormat = selected?.id;
  if (!videoFormat || req.body.format !== videoFormat) return res.status(409).json({ error: '画质信息已更新，请重新解析链接。' });
  if (!FFMPEG || !existsSync(join(dirname(FFMPEG), 'ffprobe'))) return res.status(503).json({ error: '需要安装 FFmpeg 和 ffprobe 才能合并并检查音视频。' });
  for (const job of downloadJobs.values()) {
    if (job.url === postUrl && job.format === videoFormat && ['queued', 'downloading'].includes(job.status)) return res.status(202).json({ jobId: job.id });
  }
  const job = { url: postUrl, format: videoFormat, id: randomUUID(), status: 'queued', progress: 0, detail: '正在准备下载…', filename: null, error: null, createdAt: Date.now() };
  downloadJobs.set(job.id, job);
  startDownload(job, postUrl, selected).catch((error) => {
    job.status = 'failed';
    const denied = /HTTP Error 403/i.test(error.message);
    if (denied && inspectionCache.get(postUrl)?.formats.includes(selected)) inspectionCache.delete(postUrl);
    console.warn('Reelada download', job.id, videoFormat, denied ? 'HTTP 403' : error.message === 'VERIFY' ? 'VERIFY' : error.code);
    job.error = denied ? '视频站点拒绝了下载请求（403）。请重新解析或选择其他清晰度。' : error.message === 'VERIFY' ? '成片音视频检查未通过，请重新解析。' : '下载或合并失败，请重新解析后再试。';
    job.detail = job.error;
  }).finally(() => setTimeout(() => downloadJobs.delete(job.id), 3600000).unref());
  res.status(202).json({ jobId: job.id });
});

app.get('/api/download/:jobId', (req, res) => {
  const job = downloadJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: '下载任务不存在或已过期。' });
  res.json({ status: job.status, progress: job.progress, detail: job.detail, filename: job.filename, error: job.error });
});

export function validateStreams(streams, selected) {
  const video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.some(s => s.codec_type === 'audio');
  if (!video || Math.min(video.width, video.height) !== selected.height ||
      (!audio && selected.audio !== false)) throw new Error('VERIFY');
  return audio;
}

async function startDownload(job, postUrl, selected) {
  const videoFormat = selected.id;
  const split = videoFormat.includes('+');
  await mkdir(DOWNLOAD_DIRECTORY, { recursive: true });
  job.status = 'downloading';
  job.detail = selected.audio ? '正在下载视频与音频…' : '正在下载无声视频…';
  const { stdout } = await runYtDlp([
    ...common, '--socket-timeout', '20', '--newline', '--progress', '--concurrent-fragments', String(CONCURRENT_FRAGMENTS),
    ...(FFMPEG ? ['--ffmpeg-location', FFMPEG] : []),
    '--merge-output-format', 'mp4', '--remux-video', 'mp4', '--no-overwrites',
    '--progress-template', 'download:progress:%(info.format_id)s:%(progress._percent_str)s',
    '--print', 'after_move:filepath', '-f', videoFormat,
    '--output', join(DOWNLOAD_DIRECTORY, '%(title).100B [%(id)s] ' + job.id.slice(0, 8) + '.%(ext)s'), postUrl
  ], { onData(chunk) {
    for (const [, id, value] of String(chunk).matchAll(/progress:([^:]+):\s*([\d.]+)%/g)) {
      const audio = split && id === videoFormat.split('+')[1];
      const percent = split ? (audio ? 90 + Number(value) * .08 : Number(value) * .9) : Number(value) * .98;
      job.progress = Math.max(job.progress, Math.min(98, percent));
      job.detail = job.progress >= 98 ? (selected.audio ? '正在合并并检查音视频…' : '正在检查无声视频…') : audio ? '正在下载音频…' : '正在下载视频…';
    }
  } });
  const file = stdout.split('\n').find(line => line.startsWith(DOWNLOAD_DIRECTORY + '/') && line.endsWith('.mp4'));
  if (!file) throw new Error('VERIFY');
  const probe = await execute(join(dirname(FFMPEG), 'ffprobe'), ['-v', 'error', '-show_entries',
    'stream=codec_type,width,height:stream_disposition=attached_pic', '-of', 'json', file]);
  const streams = JSON.parse(probe.stdout).streams;
  const hasAudio = validateStreams(streams, selected);
  job.status = 'completed';
  job.progress = 100;
  job.filename = basename(file);
  job.detail = hasAudio ? '已保存至下载目录' : '无声视频已保存至下载目录';
}

app.use((error, req, res, next) => {
  res.status(error.status === 404 ? 404 : 500).json({error:'无法读取本地资源。'});
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(PORT, '127.0.0.1', () => console.log(`Reelada 影达：http://127.0.0.1:${PORT}`));
}

export default app;
