import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readdirSync, readFileSync } from 'node:fs';
const read = file => readFileSync(new URL('./public/'+file,import.meta.url),'utf8');
function page(broken, title, sessionStorage) {
  const elements = {}, paths = [];
  const get = id => elements[id] ??= {value:'url',selectedIndex:0,addEventListener(k,f){ this[k]=f; },
    replaceChildren(...options){ this.options=options; },setAttribute(){},removeAttribute(){}};
  let finish;
  const context = vm.createContext({sessionStorage,document:{querySelector:get,documentElement:{}},navigator:{languages:['en']},
    localStorage:{getItem(){throw Error()},setItem(){throw Error()}},setInterval,clearInterval,Option:class {},
    fetch:async path=>{
      if(broken?.value && path.startsWith('/locales/')) return broken.value===1?new Response('',{status:404}):Response.json({bad:true});
      if(path.startsWith('/locales/')) return Response.json(JSON.parse(read(path.slice(1))));
      paths.push(path);
      if(path==='/api/inspect') return Response.json({title,formats:[{label:'4K',id:'a'},{label:'720p',id:'b'}],thumbnail:''});
      if(path==='/api/download') return Response.json({jobId:'unique'});
      return new Promise(resolve=>{finish=()=>resolve(Response.json({status:'completed',detailCode:'web.savedTo',filename:'clip.mp4'}));});
    }});
  vm.runInContext(read('i18n.js'),context);
  return {get,paths,context,finish:()=>finish()};
}
test('testLanguageFallback', async()=>{
  const {context}=page();
  const {resolveLanguage,ready}=context.ReeladaI18n;
  await ready;
  assert.equal(resolveLanguage(['pt_PT']),'pt-BR');
  assert.equal(resolveLanguage(['zh-HK']),'zh-Hant');
  assert.equal(resolveLanguage(['zz']),'en');
});
test('testSwitchWhileDownloading',async()=>{
  const {get,paths,context,finish}=page();
  await context.ReeladaI18n.ready;
  vm.runInContext(read('app.js'),context);
  await get('#parse-form').submit({preventDefault(){}});
  get('#quality').selectedIndex=1;
  get('#quality').onchange();
  const done=get('#download').click();
  await new Promise(resolve=>setImmediate(resolve));
  await context.ReeladaI18n.change('zh-Hans');
  assert.equal(get('#download').textContent,'下载中…');
  assert.equal(get('#quality').selectedIndex,1);
  finish(); await done;
  assert.deepEqual(paths,['/api/inspect','/api/download','/api/download/unique']);
  assert.match(get('#detail').textContent,/clip.mp4/);
});

test('missing or malformed English keeps buttons readable and recovers',async()=>{
  for(const value of [1,2]){
    const broken={value};
    const {context,get}=page(broken);
    vm.runInContext(read('app.js'),context);
    await context.ReeladaI18n.ready;
    assert.equal(get('#parse-button').textContent,'Analyze video');
    assert.equal(get('#download').textContent,'Download video');
    assert.match(get('#language-error').textContent,/language/i);
    broken.value=0;
    await context.ReeladaI18n.change('zh-Hans');
    assert.equal(get('#parse-button').textContent,'解析视频');
    assert.equal(get('#language-error').textContent,'');
  }
});

test('inspection distinguishes missing titles from real Chinese titles', async()=>{
  const {inspectOutput}=await import('./server.mjs');
  const formats=[{format_id:'22',width:1280,height:720,vcodec:'avc1',acodec:'aac',ext:'mp4'}];
  for(const title of [undefined,null,'','  ','视频','  Original  ']){
    const result=inspectOutput(JSON.stringify({title,formats}),false);
    assert.equal(result.title,title?.trim()?title:'');
  }
});

test('only untitled media follows language changes and session recovery',async()=>{
  for(const title of [undefined,'  ','视频','<b>Clip</b>']){
    let saved;
    const storage={getItem:()=>saved,setItem:(_,data)=>{saved=data;},removeItem:()=>{saved=null;}};
    const first=page(null,title,storage);
    await first.context.ReeladaI18n.ready;
    vm.runInContext(read('app.js'),first.context);
    await first.get('#parse-form').submit({preventDefault(){}});
    assert.equal(first.get('h2').textContent,title?.trim()?title:'Video');
    const done=first.get('#download').click();
    await new Promise(resolve=>setImmediate(resolve));
    const restored=page(null,undefined,storage);
    await restored.context.ReeladaI18n.ready;
    vm.runInContext(read('app.js'),restored.context);
    await restored.context.ReeladaI18n.change('ja');
    assert.equal(restored.get('h2').textContent,title?.trim()?title:'動画');
    assert.deepEqual(restored.paths,['/api/download/unique']);
    restored.finish(); first.finish(); await done;
  }
});

test('all shipped languages match the fallback, placeholders and served resources', async () => {
  const tags = ['en','zh-Hans','zh-Hant','ja','ko','de','fr','es','pt-BR','ru'];
  assert.deepEqual(readdirSync(new URL('./public/locales/', import.meta.url)).sort(),
    tags.map(tag => tag+'.json').sort());
  const base = JSON.parse(read('locales/en.json'));
  const slots = value => value.match(/\{\w+\}/g)?.sort() ?? [];
  const {context, get} = page();
  const api = context.ReeladaI18n;
  await api.ready;
  assert.equal(get('#language').options.length, tags.length + 1);
  for (const tag of tags) {
    const raw = read('locales/'+tag+'.json');
    const table = JSON.parse(raw);
    assert.deepEqual(Object.keys(table).sort(), Object.keys(base).sort(), tag);
    assert.equal([...raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:/g)].length, Object.keys(base).length, tag);
    await api.change(tag);
    assert.equal(context.document.documentElement.lang, tag);
    for (const [key,value] of Object.entries(table)) {
      assert.ok(typeof value === 'string' && value.trim(), tag+' '+key);
      assert.deepEqual(slots(value), slots(base[key]), tag+' '+key);
      assert.equal(api.t(key), value.replace(/\{\w+\}/g,''), tag+' '+key);
    }
  }
  const offline = page({value:1}).context.ReeladaI18n;
  await offline.ready;
  for (const [key,value] of Object.entries(base)) assert.equal(offline.t(key), value.replace(/\{\w+\}/g,''), key);
});
