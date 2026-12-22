const {t,bind}=globalThis.ReeladaI18n;
const show=(el,key,values)=>bind(el,()=>key?t(key,values):'');
let mediaTitle = '';
function renderTitle(title) {
  // Persist the source, never the localized placeholder.
  mediaTitle = typeof title === 'string' && title.trim() ? title : '';
  bind($('h2'), () => mediaTitle || t('web.video'));
}
let metadata;
function renderMeta(info) {
  metadata=info;
  bind($('#meta'),()=>{
    if(!info) return '';
    const notice=['copyright','originalSilent'].includes(info.notice)?info.notice:'unknown';
    const size=info.size?' · '+t('web.size',{size:(info.size/1048576).toFixed(1)}):'';
    return (info.silent?'⚠ MP4 · '+t('audio.'+notice):'MP4 · '+t('web.sound'))+size;
  });
}
const $ = selector => document.querySelector(selector);
const input = $('#post-url'), parse = $('#parse-button'), save = $('#download');
const result = $('#result'), message = $('#status'), detail = $('#detail'), bar = $('progress');
const quality = $("#quality");
show(parse,'web.parse'); show(save,'web.download');
let selected;
let busy = false;
let revision = 0;
const jobKey = 'reelada.activeDownload';
let active;

function remember(job) {
  active = job;
  try {
    if (job) sessionStorage.setItem(jobKey, JSON.stringify(job));
    else sessionStorage.removeItem(jobKey);
  } catch { /* Storage may be disabled; polling still works in memory. */ }
}

async function request(path, body) {
  const response = await fetch(path, body ? {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
  } : {cache:'no-store', signal:globalThis.AbortSignal?.timeout?.(10000)})
    .catch(() => { throw new Error('web.offline'); });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const error = new Error(data?.errorCode || 'web.unavailable');
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function lock(flag) {
  busy = flag;
  quality.disabled = parse.disabled = save.disabled = input.readOnly = flag;
}

function clear() {
  revision++;
  remember(null);
  selected = null;
  result.hidden = bar.hidden = true;
  show(message); show(detail);
  show(save,'web.download');
}
input.addEventListener('input', clear);
$('#parse-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  lock(true);
  clear();
  show(parse,'web.parsing');
  const url = input.value.trim();
  const submitted = revision;
  const current = () => submitted === revision && url === input.value.trim();
  const start = Date.now();
  const timer = setInterval(() => {
    show(parse,'web.seconds',{seconds:Math.floor((Date.now()-start)/1000)});
  }, 1000);
  try {
    const data = await request('/api/inspect', { url });
    if (!current()) return;
    quality.replaceChildren(...data.formats.map(f => new Option(f.label, f.id)));
    quality.onchange = () => {
      const format = data.formats[quality.selectedIndex];
      selected = { url, format:format.id };
      renderMeta({silent:format.audio===false,notice:data.audioNotice,size:format.size});
      show(detail);
      bar.hidden = true;
      save.disabled = false;
      show(save, format.audio===false?'web.anyway':'web.download');
    };
    quality.onchange();
    const poster = $('#poster');
    poster.hidden = true;
    poster.onload = () => { poster.hidden = false; };
    poster.onerror = () => { poster.hidden = true; };
    poster.removeAttribute('src');
    if (data.thumbnail.startsWith('https://')) poster.src = data.thumbnail;
    renderTitle(data.title);
    result.hidden = false;
  } catch (error) {
    if (current()) show(message,error.message||'web.unavailable');
  } finally {
    clearInterval(timer);
    show(parse,'web.parse');
    lock(false);
  }
});

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function download() {
  if (busy || (!active && !selected)) return;
  const started = revision;
  lock(true);
  bar.hidden = false;
  bar.removeAttribute('value');
  show(save,'web.downloading');
  show(detail,active?'web.restore':'web.prepare');
  try {
    if (!active) {
      const { jobId } = await request('/api/download', selected);
      if (started !== revision) return;
      remember({jobId, title:mediaTitle, metadata,
        label:quality.selectedOptions?.[0]?.textContent || 'MP4'});
    }
    let failures = 0;
    while (started === revision) {
      let job;
      try {
        job = await request('/api/download/' + encodeURIComponent(active.jobId));
        if (started !== revision) return;
        if (!['queued','downloading','completed','failed'].includes(job?.status)) throw new Error();
        failures = 0;
      } catch (error) {
        if (started !== revision) return;
        if ([404,410].includes(error.status)) throw new Error('web.expired');
        if (++failures > 3) {
          show(detail,'web.lost');
          show(save,'web.resume');
          return;
        }
        show(detail,'web.retry',{count:failures});
        await delay(1000 * 2 ** (failures - 1));
        continue;
      }
      if (job.status === 'failed') throw new Error(job.errorCode || 'web.failed');
      if (job.progress) bar.value = job.progress;
      if (job.status === 'completed') {
        bind(detail,()=>t(job.detailCode||'web.savedTo')+': '+job.filename);
        show(save,'web.saved');
        remember(null);
        break;
      }
      bind(detail,()=>t(job.detailCode||"web.downloading") + (job.progress ? ' ' + Math.floor(job.progress) + '%' : ''));
      await delay(800);
    }
  } catch (error) {
    if (started !== revision) return;
    remember(null);
    bar.hidden = true;
    show(detail,error.message||'web.unavailable');
    show(save,'web.again');
  } finally {
    lock(false);
    quality.disabled = Boolean(active) || !selected;
    save.disabled = !active;
  }
}
save.addEventListener('click', download);

try {
  const job = JSON.parse(sessionStorage.getItem(jobKey));
  if (job && typeof job.jobId === 'string' && /^[\w-]+$/.test(job.jobId)) {
    active = job;
    renderTitle(job.title);
    renderMeta(job.metadata);
    quality.replaceChildren(new Option(job.label));
    result.hidden = false;
    download();
  }
} catch { /* No readable session state. */ }
