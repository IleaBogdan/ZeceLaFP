import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/mentor.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const loaded = { exports: {} };
new Function('module', 'exports', outputText)(loaded, loaded.exports);
const { createMentorLoop, parseReview } = loaded.exports;
const review = { status: 'error', message: 'Check the update.', hint: 'What happens to earlier values?', lines: [2] };
const snapshot = { homework: 'Sum a list', code: 'total = 0\ntotal = number', revision: 1 };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function setup(t, fetcher) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  let state;
  let unauthorized = false;
  const loop = createMentorLoop({ fetcher, onChange: s => { state = s; }, onUnauthorized: () => { unauthorized = true; } });
  t.after(() => loop.stop());
  return { loop, state: () => state, unauthorized: () => unauthorized };
}

test('reviews after 10 seconds, typing does not postpone the review, unchanged code is reused', async t => {
  const calls = [];
  const c = setup(t, async (_url, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ review, revision: calls.at(-1).revision });
  });
  c.loop.update(snapshot);
  t.mock.timers.tick(5000);
  c.loop.update({ ...snapshot, code: 'total = 0\ntotal = value', revision: 2 });
  t.mock.timers.tick(4000);
  assert.equal(calls.length, 0);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].revision, 2);
  assert.equal(c.state().review.revision, 2);
  t.mock.timers.tick(30000);
  await flush();
  assert.equal(calls.length, 1);
});

test('interval changes to 60 seconds and settings are clamped', async t => {
  let calls = 0;
  const c = setup(t, async () => { calls++; return Response.json({ review, revision: 1 }); });
  c.loop.update(snapshot);
  c.loop.setSeconds(99);
  assert.equal(c.state().seconds, 60);
  t.mock.timers.tick(59000);
  assert.equal(calls, 0);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(calls, 1);
  c.loop.setSeconds(0);
  assert.equal(c.state().seconds, 10);
});

test('in-flight reviews do not overlap and stale replies do not mark changed code', async t => {
  let resolve;
  let calls = 0;
  const c = setup(t, () => { calls++; return new Promise(r => { resolve = r; }); });
  c.loop.update(snapshot);
  t.mock.timers.tick(10000);
  c.loop.update({ ...snapshot, revision: 2, code: 'total = 0\ntotal += number' });
  assert.equal(c.state().review, null);
  t.mock.timers.tick(30000);
  assert.equal(calls, 1);
  resolve(Response.json({ review, revision: 1 }));
  await flush();
  assert.equal(c.state().review, null);
  t.mock.timers.tick(1000);
  assert.equal(calls, 2);
});

test('replacing homework invalidates feedback and restarts the countdown', async t => {
  const calls = [];
  const c = setup(t, async (_url, init) => { const data = JSON.parse(init.body); calls.push(data); return Response.json({ review, revision: data.revision }); });
  c.loop.update(snapshot);
  t.mock.timers.tick(10000);
  await flush();
  c.loop.update({ ...snapshot, homework: '', revision: 2 });
  assert.equal(c.state().review, null);
  t.mock.timers.tick(20000);
  assert.equal(calls.length, 1);
  c.loop.update({ ...snapshot, homework: 'Find the maximum', revision: 3 });
  t.mock.timers.tick(9000);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(calls[1].homework, 'Find the maximum');
});

test('pause aborts requests, resume waits a full interval, stop prevents callbacks', async t => {
  let signal;
  let resolve;
  let calls = 0;
  const c = setup(t, (_url, options) => { calls++; signal = options.signal; return new Promise(r => { resolve = r; }); });
  c.loop.update(snapshot);
  t.mock.timers.tick(10000);
  c.loop.setPaused(true);
  assert.equal(signal.aborted, true);
  resolve(Response.json({ review, revision: 1 }));
  await flush();
  t.mock.timers.tick(30000);
  assert.equal(calls, 1);
  c.loop.setPaused(false);
  t.mock.timers.tick(10000);
  assert.equal(calls, 2);
  c.loop.stop();
  assert.equal(signal.aborted, true);
  resolve(Response.json({ review, revision: 1 }));
  await flush();
  assert.equal(c.state().review, null);
});

test('provider errors back off, without inventing code errors or success', async t => {
  let calls = 0;
  const c = setup(t, async () => { calls++; return Response.json({ error: 'Provider limit reached' }, { status: 429, headers: { 'Retry-After': '60' } }); });
  c.loop.update(snapshot);
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(c.state().error, 'Provider limit reached');
  assert.equal(c.state().review, null);
  t.mock.timers.tick(59000);
  assert.equal(calls, 1);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(calls, 2);
});

test('expired login redirects instead of reporting a programming error', async t => {
  const c = setup(t, async () => Response.json({ error: 'Sign in' }, { status: 401 }));
  c.loop.update(snapshot);
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(c.unauthorized(), true);
  assert.equal(c.state().review, null);
});

test('hidden tabs and empty inputs do not send reviews', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 0 });
  let visible = false;
  let calls = 0;
  const loop = createMentorLoop({ onChange: () => {}, onUnauthorized: () => {}, isVisible: () => visible,
    fetcher: async () => { calls++; return Response.json({ review, revision: 1 }); } });
  t.after(() => loop.stop());
  t.mock.timers.tick(20000);
  loop.update(snapshot);
  t.mock.timers.tick(20000);
  assert.equal(calls, 0);
  visible = true;
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(calls, 1);
});

test('invalid feedback cannot create invalid line markers', () => {
  for (const lines of [[0], [-1], [3], ['2'], [true]]) {
    assert.throws(() => parseReview({ ...review, lines }, 2));
  }
  assert.deepEqual(parseReview({ ...review, lines: [2, 2] }, 2).lines, [2]);
  assert.deepEqual(parseReview({ ...review, status: 'good', hint: '' }, 2).lines, []);
});
