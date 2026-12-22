const zh=JSON.parse(readFileSync(new URL('./public/locales/zh-Hans.json',import.meta.url),'utf8'));
const ReeladaI18n={t:key=>zh[key]||zh['web.unavailable'],bind:(el,render)=>{el.textContent=render();}};
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

function downloadPage(status, storage = new Map()) {
  const elements = {}, paths = [];
  const get = key => elements[key] ??= {value:'a',selectedIndex:0,hidden:true,
    addEventListener(k,fn){ this[k]=fn; },replaceChildren(){},removeAttribute(){}};
  vm.runInNewContext(readFileSync(new URL('./public/app.js',import.meta.url),'utf8'), {
    ReeladaI18n,document:{querySelector:get},setInterval,clearInterval,Option:class {},AbortSignal,
    setTimeout:fn=>queueMicrotask(fn),
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async path=>{
      paths.push(path);
      if (path === '/api/inspect') return Response.json({title:'clip',thumbnail:'',audioNotice:'copyright',
        formats:[{label:'720p',id:'v',audio:false}]});
      if (path === '/api/download') return Response.json({jobId:'job-1'});
      return status();
    }
  });
  return {get, paths, storage, submit:()=>get('#parse-form').submit({preventDefault(){}}),
    click:()=>get('#download').click()};
}

const completed = () => Response.json({status:'completed',progress:100,detail:'完成',filename:'clip.mp4'});

test('progress retries a transient outage without creating another job', async () => {
  let attempts = 0;
  const page = downloadPage(()=> ++attempts === 1 ? Promise.reject(new Error()) : completed());
  await page.submit();
  await Promise.all([page.click(),page.click()]);
  assert.match(page.get('#detail').textContent,/clip.mp4/);
  assert.deepEqual(page.paths,['/api/inspect','/api/download','/api/download/job-1','/api/download/job-1']);
  assert.equal(page.storage.size,0);
});

test('progress stops after three retries and resumes the same job manually', async () => {
  let offline = true;
  const page = downloadPage(()=>offline ? new Response('',{status:503}) : completed());
  await page.submit();
  await page.click();
  assert.equal(page.paths.length,6);
  assert.equal(page.get('#download').disabled,false);
  offline = false;
  await page.click();
  assert.equal(page.paths.at(-1),'/api/download/job-1');
  assert.match(page.get('#detail').textContent,/clip.mp4/);
});

test('progress restores after refresh with audio warning and forgets expired jobs', async () => {
  const page = downloadPage(()=>new Response('',{status:503}));
  await page.submit();
  await page.click();
  const refreshed = downloadPage(()=>Response.json({error:'已过期'},{status:404}),page.storage);
  await new Promise(setImmediate);
  assert.deepEqual(refreshed.paths,['/api/download/job-1']);
  assert.match(refreshed.get('#meta').textContent,/版权/);
  assert.match(refreshed.get('#detail').textContent,/过期/);
  assert.equal(page.storage.size,0);
});

test('progress ignores stale completion after input changes', async () => {
  let finish;
  const page = downloadPage(()=>new Promise(resolve=>{ finish = resolve; }));
  await page.submit();
  const pending = page.click();
  await new Promise(setImmediate);
  page.get('#post-url').input();
  finish(completed());
  await pending;
  assert.equal(page.get('#detail').textContent,'');
  assert.equal(page.storage.size,0);
});

test('audio notice: evidence belongs to this post and never overrides AAC', async () => {
  const { inspectOutput } = await import('./server.mjs');
  function inspect(muted, code='video', audio=false) {
    const media = {code, has_audio:false, clips_metadata:{music_info:{music_consumption_info:{
      should_mute_audio:muted, should_mute_audio_reason:muted ? 'licensing changes' : ''
    }}}};
    const page = Buffer.from('<script>'+JSON.stringify({data:{xig_polaris_media:{if_not_gated_logged_out:media}}})+'</script>').toString('base64');
    const formats = [{format_id:'v',height:720,vcodec:'vp9',acodec:'none'}];
    if (audio) formats.push({format_id:'a',vcodec:'none',acodec:'aac'});
    return inspectOutput(page+'\n'+JSON.stringify({id:'video',formats}), true).audioNotice;
  }
  assert.equal(inspect(true),'copyright');
  assert.equal(inspect(false),'originalSilent');
  assert.equal(inspect(undefined),'unknown');
  assert.equal(inspect(true,'other'),'unknown');
  assert.equal(inspect(true,'video',true),null);
});

test('input changes invalidate failed inspections even when returning to the same URL', async () => {
  const elements = {};
  const get = key => elements[key] ??= {value:'a', addEventListener(k,fn){ this[k]=fn; }};
  vm.runInNewContext(readFileSync(new URL('./public/app.js',import.meta.url),'utf8'), {
    ReeladaI18n,document:{querySelector:get},setInterval,clearInterval,
    fetch:async()=>({ok:false,json:async()=>({error:'inspection failed'})})
  });
  const submit = () => get('#parse-form').submit({preventDefault(){}});
  const old = submit();
  for (const value of ['b','a']) {
    get('#post-url').value = value;
    get('#post-url').input();
  }
  await old;
  assert.equal(get('#status').textContent, '');
  await submit();
  assert.equal(get('#status').textContent, '服务暂时不可用。');
});

test('input change discards stale audio notice', async () => {
  let notice = 'copyright';
  const elements = {};
  const get = key => elements[key] ??= {value:'a',selectedIndex:0,hidden:true,
    addEventListener(k,fn){ this[k]=fn; },replaceChildren(){},removeAttribute(){}};
  vm.runInNewContext(readFileSync(new URL('./public/app.js',import.meta.url),'utf8'), {
    ReeladaI18n,document:{querySelector:get},setInterval,clearInterval,Option:class {},
    fetch:async()=>({ok:true,json:async()=>({audioNotice:notice,thumbnail:'',formats:[{audio:false}]})})
  });
  const submit = () => get('#parse-form').submit({preventDefault(){}});
  const pending = submit();
  get('#post-url').value='b';
  get('#post-url').input();
  await pending;
  assert.equal(get('#result').hidden,true);
  await submit();
  assert.match(get('#meta').textContent,/版权/);
  assert.equal(get('#download').textContent,'仍然下载无声视频');
  notice = 'originalSilent';
  await submit();
  assert.match(get('#meta').textContent,/原视频/);
  notice = 'unknown';
  await submit();
  assert.match(get('#meta').textContent,/未提供具体原因/);
  assert.doesNotMatch(get('#meta').textContent,/版权|原视频/);
});
import assert from 'node:assert/strict';
import app, { qualityOptions, chooseFormat, resolveFfmpeg, resolveYtDlp, validatePostUrl } from './server.mjs';

test('accepts supported HTTPS video URLs only', () => {
  assert.equal(validatePostUrl('https://x.com/user/status/123456789'), 'https://x.com/user/status/123456789');
  assert.equal(validatePostUrl('https://twitter.com/user/status/123456789?s=20'), 'https://twitter.com/user/status/123456789?s=20');
  assert.equal(validatePostUrl('https://www.youtube.com/watch?v=BaW_jenozKc'), 'https://www.youtube.com/watch?v=BaW_jenozKc');
  assert.equal(validatePostUrl('https://youtu.be/BaW_jenozKc'), 'https://youtu.be/BaW_jenozKc');
  assert.equal(validatePostUrl('https://www.instagram.com/reel/C0ffee123/'), 'https://www.instagram.com/reel/C0ffee123/');
  assert.equal(validatePostUrl('https://example.com/user/status/123'), null);
  assert.equal(validatePostUrl('http://x.com/user/status/123'), null);
  assert.equal(validatePostUrl('https://x.com/user'), null);
});

test('uses Homebrew yt-dlp when a background service has no Homebrew PATH', () => {
  const executable = resolveYtDlp({
    environment: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    exists: (path) => path === '/opt/homebrew/bin/yt-dlp'
  });

  assert.equal(executable, '/opt/homebrew/bin/yt-dlp');
});

test('uses Homebrew ffmpeg when a background service has no Homebrew PATH', () => {
  const executable = resolveFfmpeg({
    environment: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    exists: (path) => path === '/opt/homebrew/bin/ffmpeg'
  });

  assert.equal(executable, '/opt/homebrew/bin/ffmpeg');
});

test('accepts four app platforms and rejects misleading domains', () => {
  for (const url of ['https://cn.pornhub.com/view_video.php?viewkey=abc123', 'https://www.instagram.com/reels/test/', 'https://m.youtube.com/shorts/test', 'https://mobile.x.com/user/status/123']) {
    assert.equal(validatePostUrl(url), url);
  }
  for (const url of ['https://fakepornhub.com/view_video.php?viewkey=abc', 'https://user@youtube.com/watch?v=a', 'https://youtube.com:9999/watch?v=b']) assert.equal(validatePostUrl(url), null);
});

const video = { format_id:'313', height:2160, width:3840, vcodec:'vp9', acodec:'none', ext:'webm' };
const audio = { format_id:'140', vcodec:'none', acodec:'aac', ext:'m4a' };
const muxed = { ...video, height:720, width:1280, acodec:'aac', format_id:'22', ext:'mp4' };

test('selects 4K WebM with sound over 720p MP4 and excludes 8K', () => {
  assert.equal(chooseFormat([muxed, audio, video, {...video, height:4320, width:7680, format_id:'8k'}]).id, '313+140');
  assert.equal(chooseFormat([{...video,width:2160,height:3840}, audio]).height, 2160);
});

test('never requests a silent track or duplicates embedded audio', () => {
  assert.equal(chooseFormat([video]), null);
  assert.equal(chooseFormat([video,muxed]).id,'22');
  assert.equal(chooseFormat([audio,muxed]).id,'22');
  assert.equal(chooseFormat([audio,{...video,has_drm:true}]),null);
});

test('requires an inspected format for the exact URL', async t => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening',resolve));
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/download', {
    method:'POST', headers:{'Content-Type':'application/json',Origin:'http://127.0.0.1:' + server.address().port},
    body:JSON.stringify({url:'https://youtu.be/BaW_jenozKc',format:'best'})
  });
  assert.equal(res.status,409);
});

test('uses standalone tools without a desktop application', () => {
  assert.equal(resolveYtDlp({environment:{},exists:()=>true}), '/opt/homebrew/bin/yt-dlp');
  assert.equal(resolveYtDlp({environment:{YT_DLP_BIN:'/custom'},exists:()=>true}), '/custom');
});

test('offers one choice per available quality, highest first, with sound', () => {
  const list = qualityOptions([muxed, audio, video, {...video, format_id:'401', ext:'mp4'},
    {...video, format_id:'137', height:1080, width:1920, filesize:123}]);
  assert.deepEqual(list.map(f => f.id), ['401+140','137+140','22']);
  assert.deepEqual(list.map(f => f.height), [2160,1080,720]);
});

test('X HLS audio identified by track metadata even without codec', () => {
  const track = { format_id:'hls-audio-128000-Audio',vcodec:'none',protocol:'m3u8_native',format_note:'Audio, high',ext:'mp4' };
  assert.deepEqual(qualityOptions([video,track]).map(f=>f.id), ['313+hls-audio-128000-Audio']);
  assert.deepEqual(qualityOptions([video,{...track, acodec:'none'}]), []);
  assert.deepEqual(qualityOptions([video,{...track,format_id:'unknown',format_note:''}]), []);
});

test('only explicit silent sources may offer video-only fallback; prefer sound', () => {
  assert.deepEqual(qualityOptions([video], {allowSilent:true}).map(f=>[f.id,f.audio]), [['313',false]]);
  assert.deepEqual(qualityOptions([video,muxed], {allowSilent:true}).map(f=>f.id), ['22']);
  assert.deepEqual(qualityOptions([{...video,acodec:undefined}], {allowSilent:true}), []);
});

test('output must have video at selected quality and promised audio', async () => {
  const { validateStreams } = await import('./server.mjs');
  const streams = [{codec_type:'video',width:720,height:1280}];
  assert.equal(validateStreams(streams,{height:720,audio:false}),false);
  assert.throws(()=>validateStreams(streams,{height:720,audio:true}),/VERIFY/);
  assert.throws(()=>validateStreams(streams,{height:360,audio:false}),/VERIFY/);
  assert.equal(validateStreams([...streams,{codec_type:'audio'}],{height:720,audio:true}),true);
});

test('inspection deadline stops a stalled subprocess and reports timeout', async () => {
  const {runTool} = await import('./server.mjs');
  await assert.rejects(runTool(process.execPath,['-e','setInterval(()=>{},1000)'],{timeout:120}),/INSPECT_TIMEOUT/);
});

test('fast site engine selection preserves the YouTube and custom binaries', async () => {
  const {siteTool} = await import('./server.mjs');
  assert.equal(siteTool('https://x.com/a/status/1',{},()=>true),'/opt/homebrew/bin/yt-dlp');
  assert.equal(siteTool('https://youtu.be/test',{},()=>true),'/opt/homebrew/bin/yt-dlp');
  assert.equal(siteTool('https://www.instagram.com/reel/abc/',{YT_DLP_BIN:'/custom'},()=>true),'/custom');
});

test('inspection deadline closes inherited output pipes of subprocesses', async () => {
  const {runTool} = await import('./server.mjs');
  const start=Date.now();
  await assert.rejects(runTool(process.execPath,['-e',`require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},1800)'],{stdio:'inherit'})`],{timeout:300}),/INSPECT_TIMEOUT/);
  assert.ok(Date.now()-start < 1400);
});
