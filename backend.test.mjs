import test from 'node:test';
import assert from 'node:assert/strict';
import * as backend from './server.mjs';

const video = {format_id:'v', height:720, vcodec:'vp9', acodec:'none'};
const inspect = formats => backend.inspectOutput(JSON.stringify({formats}), false);

test('storyboards and nonmedia without audio metadata do not hide silent video', () => {
  const result = inspect([video, {format_id:'sb0', ext:'mhtml', vcodec:'images', height:180},
    {format_id:'notes', ext:'json'}]);
  assert.deepEqual(result.formats.map(f => [f.id, f.audio]), [['v', false]]);
  assert.equal(result.audioNotice, 'unknown');
  assert.throws(() => inspect([video, {...video, format_id:'other', acodec:null}]), /NO_MATCH/);
});

test('unresolved audio renditions never qualify a video for silent fallback', () => {
  for (const evidence of [{ext:'m4a'}, {audio_channels:2}, {abr:128}, {format_note:'Audio only'}]) {
    assert.throws(() => inspect([video, {format_id:'a', vcodec:'none', ...evidence}]), /NO_MATCH/);
  }
});

function cache(opts) {
  assert.equal(typeof backend.InspectionCache, 'function');
  return new backend.InspectionCache(opts);
}

test('oldest inspection evicted at capacity, expired results swept without reads', async () => {
  let now = 0;
  const c = cache({capacity:2, ttl:10, now:() => now});
  for (const id of ['a','b','c']) await c.inspect(id, async () => ({id}));
  assert.equal(c.get('a'), null);
  assert.equal(c.get('b').id, 'b');
  now = 10;
  assert.equal(c.prune(), 2);
  assert.equal(c.get('c'), null);
});

test('authorization change detaches pending inspections and removes cached results', async () => {
  const c = cache();
  await c.inspect('cached', async () => ({id:'old'}));
  const old = Promise.withResolvers();
  const task = c.inspect('same', () => old.promise);
  c.invalidate();
  assert.equal(c.get('cached'), null);
  await c.inspect('same', async () => ({id:'new'}));
  old.resolve({id:'old'});
  await task;
  assert.equal(c.get('same').id, 'new');
});

test('pending work is capped but duplicate inspections share a slot', async () => {
  const c = cache({maxPending:1});
  const pending = Promise.withResolvers();
  const task = c.inspect('same', () => pending.promise);
  const duplicate = c.inspect('same', () => assert.fail('duplicate loader'));
  await assert.rejects(c.inspect('extra', async () => ({})), /INSPECT_BUSY/);
  pending.resolve({id:'first'});
  assert.deepEqual(await task, await duplicate);
  await c.inspect('extra', async () => ({}));
});
