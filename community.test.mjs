import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, mkdtemp, mkdir, copyFile, symlink, rm, rename } from 'node:fs/promises';
import app, {runTool} from './server.mjs';

let server, origin;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(() => server.close());

test('only same-origin JSON submissions reach validation', async () => {
  for (const [headers, expected] of [
    [{},403], [{Origin:'https://example.org'},403], [{Origin:'null'},403],
    [{Origin:origin,'Content-Type':'text/plain'},415], [{Origin:origin},400]
  ]) {
    const res = await fetch(origin+'/api/inspect',{method:'POST',body:'{}',
      headers:{'Content-Type':'application/json', ...headers}});
    assert.equal(res.status,expected);
  }
});
test('no extension session API or cross-site reads', async () => {
  assert.equal((await fetch(origin+'/api/x-session/status')).status,404);
  assert.equal((await fetch(origin+'/api/download/test',{headers:{Origin:'https://example.org'}})).status,403);
});
test('local source offer matches the running project without exposing dotfiles', async () => {
  const res = await fetch(origin+'/source.json');
  assert.equal(res.status,200);
  const files = await res.json();
  const expected = [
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
    ".gitignore","LICENSE","README.md","SECURITY.md","THIRD_PARTY.md","package.json","package-lock.json","public/index.html","public/styles.css","public/app.js","public/icon.svg","public/i18n.js", "i18n.test.mjs", "public/locales/en.json", "public/locales/zh-Hans.json", "public/locales/zh-Hant.json", "public/locales/ja.json", "public/locales/ko.json", "public/locales/de.json", "public/locales/fr.json", "public/locales/es.json", "public/locales/pt-BR.json", "public/locales/ru.json","server.mjs","backend.test.mjs","community.test.mjs","server.test.mjs"];
  assert.deepEqual(Object.keys(files).sort(),expected.sort());
  for (const file of expected) {
    assert.equal(files[file],await readFile(new URL(file,import.meta.url),'utf8'));
  }
  assert.ok(!Object.keys(files).some(p=>p.includes('..') || p.startsWith('.env')));
  assert.equal((await fetch(origin+'/.git/config')).status,404);
});

test('isolated runs resolve explicit output without touching the normal downloads directory', async () => {
  const {outputDirectory} = await import('./server.mjs');
  assert.equal(outputDirectory({REELADA_DOWNLOAD_DIR:'/tmp/example-output'}), '/tmp/example-output');
});

test('timeout covers open pipes even after the launcher exits', async () => {
  const launcher = `require('node:child_process').spawn(process.execPath,
    ['-e','setTimeout(()=>{},1200)'],{stdio:'inherit'}).unref()`;
  await assert.rejects(runTool(process.execPath,['-e',launcher],{timeout:350}),/INSPECT_TIMEOUT/);
});
test('split UTF-8 output preserves paths and diagnostic text', async () => {
  const script = `for(const stream of [process.stdout,process.stderr]){
    const bytes=Buffer.from('中');
    stream.write(bytes.subarray(0,1));
    setTimeout(()=>stream.write(bytes.subarray(1)),60);
  }`;
  assert.deepEqual(await runTool(process.execPath,['-e',script]),{stdout:'中',stderr:'中'});
});
test('streamed downloads retain the final filename without unbounded progress logs',async () => {
  const script = "process.stdout.write('x'.repeat(200000)+'end');process.stderr.write('y'.repeat(200000))";
  const result = await runTool(process.execPath,['-e',script],{onData(){}});
  assert.ok(result.stdout.endsWith('end') && result.stdout.length <= 65536 && result.stderr.length <= 65536);
});

test('published page, documentation and lock describe the running candidate', async () => {
  const files = await (await fetch(origin+'/source.json')).json();
  const {version} = JSON.parse(files['package.json']);
  const lock = JSON.parse(files['package-lock.json']);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  assert.ok((await (await fetch(origin+'/')).text()).includes(version));
  for (const file of ['README.md', 'README.zh-CN.md', 'CHANGELOG.md']) {
    assert.equal(files[file].match(/\d+\.\d+\.\d+-dev\.\d+/)?.[0], version, file);
  }
});


import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
test('startup rejects symlinks and serves an immutable source and page snapshot', async t => {
  const fixture = await mkdtemp(fileURLToPath(new URL('./.snapshot-', import.meta.url)));
  t.after(() => rm(fixture, {recursive:true, force:true}));
  const files = await (await fetch(origin + '/source.json')).json();
  for (const file of Object.keys(files)) {
    const path = join(fixture,file);
    await mkdir(dirname(path), {recursive:true});
    await copyFile(new URL(file, import.meta.url), path);
  }
  const entry = pathToFileURL(join(fixture,'server.mjs')).href;
  const isolated = (await import(entry)).default.listen(0,'127.0.0.1');
  t.after(() => isolated.close());
  await once(isolated,'listening');
  const local = 'http://127.0.0.1:' + isolated.address().port;
  const page = join(fixture,'public/index.html');
  await rename(page, page+'.original');
  await symlink(join(fixture,'LICENSE'),page);
  assert.equal((await (await fetch(local+'/source.json')).json())['public/index.html'] === files['public/index.html'], true);
  assert.equal((await (await fetch(local+'/')).text()) === files['public/index.html'], true);
  await assert.rejects(import(entry+'?recheck'), /Unsafe source/);
});
