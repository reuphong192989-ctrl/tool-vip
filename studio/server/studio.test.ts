import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STUDIO_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));

const { parsePromptLine, csvToPromptLines, matchRefsToRows, splitPrompts } = await import('./prompts.ts');
const { KeyPool } = await import('./keypool.ts');
const { JobQueue } = await import('./queue.ts');
const { loadProviders } = await import('./providers/registry.ts');
const { loadSettings, resolveFile } = await import('./store.ts');
const { composeBatch } = await import('./compose.ts');
const { CharacterLibrary } = await import('./characters.ts');
const { createApp } = await import('./app.ts');

const { spawnSync } = await import('node:child_process');
const hasFfmpeg = !spawnSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version']).error;

test('inline tags are parsed and stripped', () => {
  const p = parsePromptLine('A cat on the moon [8s] [9:16] [x3] [seed:42] [1080p] [no: blur, text] with @Luna and @Bo_2');
  assert.equal(p.prompt, 'A cat on the moon with @Luna and @Bo_2');
  assert.deepEqual(p.params, { durationSeconds: 8, aspectRatio: '9:16', count: 3, seed: 42, resolution: '1080p', negativePrompt: 'blur, text' });
  assert.deepEqual(p.mentions, ['Luna', 'Bo_2']);
  assert.equal(parsePromptLine('keep [this text] here').prompt, 'keep [this text] here');
  assert.deepEqual(parsePromptLine('email a@b.com').mentions, []);
});

test('prompt splitting and CSV import', () => {
  assert.deepEqual(splitPrompts('a\n\n# comment\n  b  \n// x'), ['a', 'b']);
  const lines = csvToPromptLines('prompt,aspect,duration\n"A, quoted ""prompt""",16:9,6\nplain,,\n');
  assert.deepEqual(lines, ['A, quoted "prompt" [16:9] [6s]', 'plain']);
});

test('reference files match rows by number', () => {
  const m = matchRefsToRows(['1.png', '01_b.jpg', 'row3.webp', 'scene-2.png', 'cover.png', '99.png'], 3);
  assert.deepEqual(m.get(0), ['1.png', '01_b.jpg']);
  assert.deepEqual(m.get(1), ['scene-2.png']);
  assert.deepEqual(m.get(2), ['row3.webp']);
  assert.equal(m.size, 3);
});

test('key pool spreads load, cools down on rate limit, parks bad keys', () => {
  const pool = new KeyPool(['k1', 'k2'], 1);
  const a = pool.acquire()!;
  const b = pool.acquire()!;
  assert.notEqual(a, b);
  assert.equal(pool.acquire(), null);
  pool.release(a, 'rate_limit', { retryAfterMs: 60_000 });
  pool.release(b, 'auth');
  assert.equal(pool.acquire(), null);
  assert.ok(pool.nextAvailableAt() > Date.now());
  pool.update(['k1', 'k2'], 1); // editing settings re-enables parked keys
  assert.equal(pool.acquire(), 'k2');
});

async function setup() {
  const providers = await loadProviders();
  const settings = loadSettings([...providers.keys()]);
  settings.providers.mock.concurrency = 4;
  settings.providers.mock.startGapMs = 0;
  settings.providers.mock.maxAttempts = 3;
  const queue = new JobQueue(providers, () => settings, { tickMs: 20, backoffBaseMs: 10, persist: false });
  const chars = new CharacterLibrary();
  return { providers, settings, queue, chars };
}

function waitBatch(queue: InstanceType<typeof JobQueue>, batchId: string, timeout = 30_000) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), timeout);
    const check = () => {
      const jobs = queue.list({ batchId });
      if (jobs.length && jobs.every((j) => ['done', 'failed', 'canceled'].includes(j.status))) {
        clearTimeout(t);
        queue.off('job', check);
        resolve();
      }
    };
    queue.on('job', check);
    check();
  });
}

test('batch: retries transient errors, rate limits without burning attempts, fails policy fast', async () => {
  const { queue, chars } = await setup();
  const { batchId, jobs } = composeBatch(
    { prompts: 'ok one [x2]\nflaky !flaky\nlimited !ratelimit\nbad !policy', image: { provider: 'mock', model: 'mock-image', params: { extra: { delayMs: 5 } } } },
    chars,
  );
  queue.addBatch(jobs);
  await waitBatch(queue, batchId);
  const byPrompt = Object.fromEntries(queue.list({ batchId }).map((j) => [j.prompt, j]));
  assert.equal(byPrompt['ok one'].status, 'done');
  assert.equal(byPrompt['ok one'].outputs.length, 2);
  assert.equal(byPrompt['flaky !flaky'].status, 'done');
  assert.equal(byPrompt['flaky !flaky'].attempts, 2);
  assert.equal(byPrompt['limited !ratelimit'].status, 'done');
  assert.equal(byPrompt['limited !ratelimit'].attempts, 1);
  assert.equal(byPrompt['bad !policy'].status, 'failed');
  assert.equal(byPrompt['bad !policy'].attempts, 1);
  assert.equal(byPrompt['bad !policy'].errorKind, 'policy');
  for (const o of byPrompt['ok one'].outputs) assert.ok(fs.existsSync(resolveFile(o, loadSettings(['mock']).outputDir)));
  await queue.close();
});

test('characters expand into prompt and refs', async () => {
  const { chars, queue } = await setup();
  await queue.close();
  const img = 'uploads/luna.png';
  chars.upsert({ name: 'Luna', notes: 'silver hair, red scarf', voice: 'soft, calm', images: [img] });
  const { jobs } = composeBatch({ prompts: '@luna walks [6s]', mode: 'single', target: 'video', video: { provider: 'mock', model: 'mock-video' } }, chars);
  assert.match(jobs[0].prompt, /^Luna walks\n\nCharacters — Luna: silver hair, red scarf\. Voice: soft, calm$/);
  assert.deepEqual(jobs[0].refs, [img]);
  assert.equal(jobs[0].params.durationSeconds, 6);
});

test('dependency failure cascades, retry revives the chain', async () => {
  const { queue, chars } = await setup();
  const { batchId, jobs } = composeBatch(
    { prompts: 'img !policy || video of it [2s]', mode: 'imageToVideo', image: { provider: 'mock', model: 'mock-image' }, video: { provider: 'mock', model: 'mock-video' } },
    chars,
  );
  const created = queue.addBatch(jobs);
  await waitBatch(queue, batchId);
  const [img, vid] = created.map((j) => queue.get(j.id)!);
  assert.equal(img.status, 'failed');
  assert.equal(vid.status, 'failed');
  assert.match(vid.error!, /phụ thuộc/);
  img.prompt = 'img fixed'; // pretend the user edited it
  queue.retry([img.id]);
  assert.equal(queue.get(vid.id)!.status, 'waiting');
  if (hasFfmpeg) {
    await waitBatch(queue, batchId);
    assert.equal(queue.get(vid.id)!.status, 'done');
  }
  await queue.close();
});

test('chain mode: each scene starts from the previous last frame, then concat', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { queue, chars, settings } = await setup();
  const { batchId, jobs } = composeBatch(
    { prompts: 'scene one [2s]\nscene two [2s]\nscene three [2s]', mode: 'chain', concat: true, video: { provider: 'mock', model: 'mock-video', params: { aspectRatio: '16:9' } } },
    chars,
  );
  assert.equal(jobs.length, 4);
  assert.deepEqual(jobs[1].deps, [{ jobId: 't0', use: 'firstFrame', transform: 'lastFrame' }]);
  queue.addBatch(jobs);
  await waitBatch(queue, batchId, 60_000);
  const list = queue.list({ batchId });
  assert.ok(list.every((j) => j.status === 'done'), JSON.stringify(list.map((j) => [j.status, j.error])));
  const concat = list.find((j) => j.kind === 'tool')!;
  const file = resolveFile(concat.outputs[0], settings.outputDir);
  const { probe } = await import('./providers/local.ts');
  const meta = await probe(file);
  assert.ok(meta.duration > 5.5 && meta.duration < 6.6, `duration ${meta.duration}`);
  assert.ok(meta.hasAudio);
  await queue.close();
});

test('stop puts running jobs back without using an attempt', async () => {
  const { queue, chars } = await setup();
  const { batchId, jobs } = composeBatch({ prompts: 'slow', image: { provider: 'mock', model: 'mock-image', params: { extra: { delayMs: 2000 } } } }, chars);
  const [job] = queue.addBatch(jobs);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(queue.get(job.id)!.status, 'running');
  queue.stop();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(queue.get(job.id)!.status, 'queued');
  assert.equal(queue.get(job.id)!.attempts, 0);
  queue.run();
  await waitBatch(queue, batchId);
  assert.equal(queue.get(job.id)!.status, 'done');
  await queue.close();
});

test('HTTP: UI guard, API key, batch submit and status', async () => {
  const { providers, settings, queue, chars } = await setup();
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;
  try {
    // write without the UI header is refused (CSRF guard)
    let r = await fetch(`${base}/api/queue/pause`, { method: 'POST' });
    assert.equal(r.status, 403);
    r = await fetch(`${base}/api/meta`);
    assert.equal(r.status, 200);
    // v1 needs the key
    r = await fetch(`${base}/api/v1/models`);
    assert.equal(r.status, 401);
    r = await fetch(`${base}/api/v1/batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey },
      body: JSON.stringify({ prompts: ['a red apple', 'a green pear'], image: { provider: 'mock', model: 'mock-image' } }),
    });
    assert.equal(r.status, 201);
    const { batchId } = (await r.json()) as { batchId: string };
    await waitBatch(queue, batchId);
    r = await fetch(`${base}/api/v1/batches/${batchId}`, { headers: { Authorization: `Bearer ${settings.apiKey}` } });
    const body = (await r.json()) as { finished: boolean; jobs: { outputUrls: string[] }[] };
    assert.equal(body.finished, true);
    const img = await fetch(body.jobs[0].outputUrls[0], { headers: { 'X-API-Key': settings.apiKey } });
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    // path traversal is rejected
    r = await fetch(`${base}/api/v1/files/output/..%2f..%2fstate%2fsettings.json`, { headers: { 'X-API-Key': settings.apiKey } });
    assert.ok(r.status === 400 || r.status === 404);
    // bad model is a 400, not a crash
    r = await fetch(`${base}/api/batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-studio-ui': '1' },
      body: JSON.stringify({ prompts: 'x', image: { provider: 'mock', model: 'nope' } }),
    });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
  }
});
