(() => {
  const names = {"en":"English","zh-Hans":"简体中文","zh-Hant":"繁體中文","ja":"日本語","ko":"한국어","de":"Deutsch","fr":"Français","es":"Español","pt-BR":"Português (Brasil)","ru":"Русский"};
  const bindings = new Map();
  const picker = document.querySelector('#language');
  const auto = new Option('', 'system');
  picker.replaceChildren(auto, ...Object.entries(names).map(([tag,name])=>new Option(name,tag)));
  function resolveLanguage(preferred) {
    for (const tag of preferred) {
      const parts = tag.toLowerCase().split(/[-_]/);
      if (parts[0]==='zh') return !parts.includes('hans') && parts.some(x=>['hant','tw','hk','mo'].includes(x))?'zh-Hant':'zh-Hans';
      if (parts[0]==='pt') return 'pt-BR';
      if (Object.hasOwn(names,parts[0])) return parts[0];
    }
    return 'en';
  }
  // Emergency copy of the baseline; keep the interface usable during a failed fetch.
  const emergency = {
  "web.invalidBody": "Invalid request.",
  "web.video": "Video",
  "web.parseFailed": "Analysis failed.",
  "web.badLink": "Enter a valid X/Twitter, YouTube, Instagram or Pornhub video URL.",
  "web.busy": "Too many requests. Try again later.",
  "web.timeout": "Analysis timed out. Check your network and retry.",
  "web.noFormat": "No suitable format up to 4K, or incomplete audio information.",
  "web.missingTool": "Install yt-dlp first: brew install yt-dlp",
  "web.noVideo": "No video found. Try another public post.",
  "web.restricted": "Video unavailable. It may be private, restricted or expired.",
  "web.invalidLink": "Invalid URL.",
  "web.stale": "Quality options changed. Analyze again.",
  "web.ffmpeg": "Install FFmpeg and ffprobe to merge and verify media.",
  "web.prepare": "Preparing download…",
  "web.denied": "Download refused (403). Analyze again or change quality.",
  "web.verify": "Media verification failed. Analyze again.",
  "web.failed": "Download or merge failed. Analyze again.",
  "web.expired": "Download not found or expired. Analyze again.",
  "web.both": "Downloading video and audio…",
  "web.silent": "Downloading silent video…",
  "web.merge": "Merging and verifying media…",
  "web.verifySilent": "Checking silent video…",
  "web.audio": "Downloading audio…",
  "web.stream": "Downloading video…",
  "web.savedTo": "Saved to the download folder",
  "web.silentTo": "Silent video saved to the download folder",
  "web.resource": "Cannot read local resources.",
  "web.title": "Reelada · 4K video downloader",
  "web.intro": "Choose quality up to 4K. Audio, when available, is merged into MP4.",
  "web.url": "Video URL",
  "web.paste": "Paste a video link",
  "web.parse": "Analyze video",
  "web.quality": "Quality",
  "web.download": "Download video",
  "web.progress": "Download progress",
  "web.footer": "Saved to Downloads by default. Only download videos you have permission to save.",
  "web.source": "Download source code",
  "web.language": "Language",
  "web.system": "Follow browser",
  "web.offline": "Cannot connect to local download service.",
  "web.unavailable": "Service temporarily unavailable.",
  "web.parsing": "Analyzing…",
  "web.seconds": "Analyzing · {seconds} s",
  "web.size": "About {size} MB",
  "web.sound": "With audio",
  "web.anyway": "Download without sound",
  "web.downloading": "Downloading…",
  "web.restore": "Restoring download progress…",
  "web.lost": "Progress unavailable. Download may still be running.",
  "web.resume": "Resume tracking",
  "web.retry": "Reconnecting ({count}/3)…",
  "web.saved": "Saved",
  "web.again": "Analyze again",
  "audio.copyright": "Music licensing restrictions prevent this download from including audio.",
  "audio.originalSilent": "The original video has no audio.",
  "audio.unknown": "This video has no audio track. The platform did not specify why."
};
  let strings={},base=emergency,generation=0;
  function t(key,values={}) {
    const template = Object.hasOwn(strings,key) && strings[key] || (Object.hasOwn(base,key) && base[key]) || base['web.unavailable'] || '';
    return template.replace(/\{(\w+)\}/g,(_,name)=>values[name] ?? '');
  }
  function bind(element, render) {
    bindings.set(element,render);
    element.textContent=render();
  }
  async function load(tag) {
    const response=await fetch('/locales/'+tag+'.json');
    if(!response.ok) throw new Error();
    const table=await response.json();
    if(!table || typeof table!=='object' || Object.keys(emergency).some(key=>
      typeof table[key]!=='string' || !table[key].trim())) throw new Error();
    return table;
  }
  async function change(choice) {
    const ticket=++generation;
    if(!Object.hasOwn(names,choice)) choice='system';
    picker.value=choice;
    try { localStorage.setItem('reelada.language',choice); } catch {}
    let lang=choice==='system'?resolveLanguage(navigator.languages):choice;
    const [fallback,selected]=await Promise.all([load('en').catch(()=>null),lang==='en'?null:load(lang).catch(()=>null)]);
    if(ticket!==generation) return;
    document.querySelector('#language-error').textContent =
      !fallback || (lang!=='en' && !selected) ? 'Language pack unavailable. Using fallback text.' : '';
    base=fallback||emergency;
    strings=selected||base;
    document.documentElement.lang=selected?lang:'en';
    document.title=t('web.title');
    auto.textContent=t('web.system');
    picker.setAttribute('aria-label',t('web.language'));
    document.querySelector('#post-url').placeholder=t('web.paste');
    document.querySelector('progress').setAttribute('aria-label',t('web.progress'));
    document.querySelector('meta[name="description"]').setAttribute('content',t('web.intro'));
    for(const [el,render] of bindings) el.textContent=render();
  }
  for(const el of document.querySelectorAll?.('[data-msg]')||[]) bind(el,()=>t(el.dataset.msg));
  picker.addEventListener('change',()=>change(picker.value));
  let saved;
  try { saved=localStorage.getItem('reelada.language'); } catch {}
  globalThis.ReeladaI18n={t,bind,resolveLanguage,change,ready:change(saved)};
})();
