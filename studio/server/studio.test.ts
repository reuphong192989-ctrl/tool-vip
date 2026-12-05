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
const { matchRefsByKeyword, resolveKeywordRefs, keywordOf } = await import('./refmatch.ts');
const { pairFrames } = await import('./framepair.ts');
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

test('reference files match rows by keyword, @file picks one exact file', () => {
  const f = (name: string) => ({ name, path: `uploads/${name}` });
  const files = [f('man.jpg'), f('man_2.jpg'), f('Cô Gái.png'), f('old man.png'), f('3.png'), f('cat.png')];
  assert.equal(keywordOf('man_02.jpg'), 'man');
  assert.equal(keywordOf('3.png'), null); // row numbers are not keywords
  assert.equal(keywordOf('scene-3.webp'), null);
  const rows = ['A man walks a catalog', '@man_2 drinks tea with co gai', 'An old man smiles', 'nothing here'];
  const m = matchRefsByKeyword(rows, files);
  // "catalog" must not match "cat" (whole words only)
  assert.deepEqual(m.filter((x) => x.row === 0).map((x) => x.keyword), ['man']);
  assert.equal(m.find((x) => x.row === 0)!.candidates.length, 2);
  // explicit @man_2 is one file; accents are ignored
  const r1 = m.filter((x) => x.row === 1);
  assert.deepEqual(r1.map((x) => [x.keyword, x.candidates.length, x.explicit]).sort(), [['co gai', 1, false], ['man', 1, true]]);
  // "old man" beats "man"
  assert.deepEqual(m.filter((x) => x.row === 2).map((x) => x.keyword), ['old man']);
  assert.equal(m.some((x) => x.row === 3), false);
  // the first candidate by name is the default; a choice overrides it
  assert.deepEqual(resolveKeywordRefs(m)[0], ['uploads/man.jpg']);
  assert.deepEqual(resolveKeywordRefs(m, { '0:man': 'uploads/man_2.jpg' })[0], ['uploads/man_2.jpg']);
});

test('start/end pictures pair by folder order', () => {
  const s = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `${i + 1}.png`, path: `u/s${i + 1}` })).reverse(); // order comes from names
  const e = (n: number) => Array.from({ length: n }, (_, i) => `u/e${i + 1}.png`);
  let p = pairFrames({ mode: 'pairs', starts: s(3), ends: e(3) }, 3);
  assert.deepEqual(p.firstFrames, { 0: 'u/s1', 1: 'u/s2', 2: 'u/s3' });
  assert.deepEqual(p.lastFrames, { 0: 'u/e1.png', 1: 'u/e2.png', 2: 'u/e3.png' });
  assert.deepEqual(p.warnings, []);
  p = pairFrames({ mode: 'sharedStart', starts: s(1), ends: e(2) }, 3);
  assert.deepEqual(p.firstFrames, { 0: 'u/s1', 1: 'u/s1', 2: 'u/s1' });
  assert.equal(Object.keys(p.lastFrames).length, 2);
  assert.match(p.warnings[0], /Thiếu ảnh cuối/);
  p = pairFrames({ mode: 'sharedEnd', starts: s(2), ends: e(1) }, 2);
  assert.deepEqual(p.lastFrames, { 0: 'u/e1.png', 1: 'u/e1.png' });
  // cascade: N pictures give N-1 pairs and the missing spare is called out
  p = pairFrames({ mode: 'cascade', starts: s(3) }, 3);
  assert.deepEqual(p.firstFrames, { 0: 'u/s1', 1: 'u/s2', 2: 'u/s3' });
  assert.deepEqual(p.lastFrames, { 0: 'u/s2', 1: 'u/s3' });
  assert.match(p.warnings.join(' '), /dự phòng/);
  p = pairFrames({ mode: 'cascade', starts: s(4) }, 3);
  assert.deepEqual(p.lastFrames, { 0: 'u/s2', 1: 'u/s3', 2: 'u/s4' });
  assert.deepEqual(p.warnings, []);
});

test('composeBatch: keyword refs, frame sets and reference modes', async () => {
  const { chars, queue } = await setup();
  await queue.close();
  const refFiles = [{ name: 'man.jpg', path: 'uploads/man.jpg' }];
  const img = { provider: 'mock', model: 'mock-image' };
  const a = composeBatch({ prompts: 'a man runs\na dog runs', refFiles, image: img }, chars);
  assert.deepEqual(a.jobs[0].refs, ['uploads/man.jpg']);
  assert.deepEqual(a.jobs[1].refs, []);

  const vid = { provider: 'mock', model: 'mock-video' };
  const v = composeBatch({ prompts: 'one\ntwo', mode: 'single', target: 'video', video: vid, frameSet: { mode: 'cascade', starts: ['u/1.png', 'u/2.png', 'u/3.png'] } }, chars);
  assert.equal(v.jobs[0].firstFrame, 'u/1.png');
  assert.equal(v.jobs[0].lastFrame, 'u/2.png');
  assert.equal(v.jobs[1].lastFrame, 'u/3.png');
  assert.deepEqual(v.warnings, []);
  assert.throws(() => composeBatch({ prompts: 'x', mode: 'chain', video: vid, frameSet: { mode: 'pairs', starts: ['u/1.png'] } }, chars), /Từng prompt/);

  const first = composeBatch({ prompts: 'a\nb\nc', image: img, refMode: 'first' }, chars);
  assert.deepEqual(first.jobs.map((j) => j.deps.map((d) => d.jobId)), [[], [first.jobs[0].tempId], [first.jobs[0].tempId]]);
  assert.equal(first.jobs[1].deps[0].use, 'ref');
  const seq = composeBatch({ prompts: 'a\nb\nc', image: img, refMode: 'sequential' }, chars);
  assert.deepEqual(seq.jobs.map((j) => j.deps.map((d) => d.jobId)), [[], [seq.jobs[0].tempId], [seq.jobs[1].tempId]]);
  const none = composeBatch({ prompts: 'a\nb', mode: 'single', target: 'video', video: vid, refMode: 'first' }, chars);
  assert.match(none.warnings[0], /bước tạo ảnh/);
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

// ---------- xlsx import ----------

/** Builds a .xlsx (zip) in memory with deflated entries, like Excel does. */
async function makeXlsx(files: Record<string, string>) {
  const zlib = await import('node:zlib');
  const crc32 = (buf: Buffer) => zlib.crc32(buf);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(raw), 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(raw), 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, nameBuf, comp);
    centrals.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

test('xlsx: first sheet in workbook order, shared/inline strings, gaps, then CSV import', async () => {
  const { readXlsx, rowsToCsv } = await import('../client/xlsx.ts');
  const xlsx = await makeXlsx({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Prompts" sheetId="2" r:id="rId7"/><sheet name="Other" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>prompt</t></si><si><t>duration</t></si><si><r><t>Mèo, </t></r><r><t xml:space="preserve">trên &quot;trăng&quot;</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>wrong sheet</t></is></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':
      '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>6</v></c></row>' +
      '<row r="3"/>' +
      '<row r="4"><c r="A4" t="inlineStr"><is><t>chó &amp; mèo</t></is></c></row>' +
      '</sheetData></worksheet>',
  });
  const rows = await readXlsx(xlsx);
  assert.deepEqual(rows, [['prompt', '', 'duration'], ['Mèo, trên "trăng"', '', '6'], ['chó & mèo']]);
  assert.deepEqual(csvToPromptLines(rowsToCsv(rows)), ['Mèo, trên "trăng" [6s]', 'chó & mèo']);
  await assert.rejects(readXlsx(new Uint8Array([1, 2, 3])), /xlsx/);
});

// ---------- queue order ----------

test('move: selected waiting jobs jump to the front (order kept) or go to the back', async () => {
  const { queue, chars } = await setup();
  queue.pause();
  const { jobs } = composeBatch({ prompts: 'a\nb\nc\nd', image: { provider: 'mock', model: 'mock-image' } }, chars);
  const created = queue.addBatch(jobs);
  const [a, b, c, d] = created.map((j) => j.id);
  const order = () =>
    queue
      .list()
      .filter((j) => j.status === 'queued')
      .sort((x, y) => (y.priority ?? 0) - (x.priority ?? 0) || x.createdAt - y.createdAt || x.index - y.index)
      .map((j) => j.id);
  assert.deepEqual(order(), [a, b, c, d]);
  assert.deepEqual(queue.move([c, d], 'top'), [c, d]);
  assert.deepEqual(order(), [c, d, a, b]);
  queue.move([c], 'bottom');
  assert.deepEqual(order(), [d, a, b, c]);
  assert.deepEqual(queue.move(['nope'], 'top'), []);
  await queue.close();
});

// ---------- agent-facing API ----------

test('HTTP v1: health without key, model capabilities, error codes, move', async () => {
  const { providers, settings, queue, chars } = await setup();
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const key = { 'X-API-Key': settings.apiKey, 'Content-Type': 'application/json' };
  try {
    let r = await fetch(`${base}/health`);
    assert.equal(r.status, 200);
    const health = (await r.json()) as Record<string, unknown>;
    assert.equal(health.ok, true);
    assert.equal(health.app, 'vip-studio');
    assert.equal(Object.keys(health).sort().join(), 'api,app,ok,version');

    r = await fetch(`${base}/models`);
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: 'API key không hợp lệ', code: 'unauthorized' });

    r = await fetch(`${base}/models`, { headers: key });
    const provs = (await r.json()) as { id: string; available: boolean; reason?: string; models: { id: string; maxRefs: number; modes: string[]; referenceBinding: string }[] }[];
    const mock = provs.find((p) => p.id === 'mock')!;
    assert.equal(mock.available, true);
    const mv = mock.models.find((m) => m.id === 'mock-video')!;
    assert.deepEqual(mv.modes, ['text', 'firstFrame', 'firstLastFrame', 'refs']);
    assert.equal(mv.referenceBinding, 'position');
    const gem = provs.find((p) => p.id === 'gemini')!;
    assert.equal(gem.available, false);
    assert.equal(gem.reason, 'no_credentials');
    assert.equal(gem.models.find((m) => m.id.startsWith('imagen-4.0-generate'))!.maxRefs, 0);
    assert.ok(!JSON.stringify(provs).includes(settings.apiKey));

    r = await fetch(`${base}/jobs/nope`, { headers: key });
    assert.equal(r.status, 404);
    assert.equal(((await r.json()) as { code: string }).code, 'not_found');
    r = await fetch(`${base}/no-such-endpoint`, { headers: key });
    assert.equal(r.status, 404);
    assert.equal(((await r.json()) as { code: string }).code, 'not_found');
    r = await fetch(`${base}/batches`, { method: 'POST', headers: key, body: JSON.stringify({ prompts: [] }) });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { code: string }).code, 'invalid_request');

    queue.pause();
    r = await fetch(`${base}/batches`, { method: 'POST', headers: key, body: JSON.stringify({ prompts: ['x', 'y'], image: { provider: 'mock', model: 'mock-image' } }) });
    const { jobs } = (await r.json()) as { jobs: { id: string }[] };
    r = await fetch(`${base}/jobs/move`, { method: 'POST', headers: key, body: JSON.stringify({ ids: [jobs[1].id], to: 'top' }) });
    assert.deepEqual(await r.json(), { moved: [jobs[1].id] });
    r = await fetch(`${base}/jobs/move`, { method: 'POST', headers: key, body: JSON.stringify({ ids: [jobs[1].id], to: 'sideways' }) });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
  }
});

test('dependency failures are tagged with errorKind dependency', async () => {
  const { queue, chars } = await setup();
  const { batchId, jobs } = composeBatch(
    { prompts: 'img !policy || v', mode: 'imageToVideo', image: { provider: 'mock', model: 'mock-image' }, video: { provider: 'mock', model: 'mock-video' } },
    chars,
  );
  const [, vid] = queue.addBatch(jobs);
  await waitBatch(queue, batchId);
  assert.equal(queue.get(vid.id)!.errorKind, 'dependency');
  await queue.close();
});

// ---------- prompt assistant ----------

test('llm helpers: tags split off, answers parsed from JSON, fences or lists', async () => {
  const { splitTags, parsePrompts, systemPrompt } = await import('./llm.ts');
  assert.deepEqual(splitTags('@Luna walks [8s] in [the rain] [9:16]'), { text: '@Luna walks in [the rain]', tags: ['[8s]', '[9:16]'] });
  assert.deepEqual(parsePrompts('{"prompts": ["a\\nb", "c"]}'), ['a b', 'c']);
  assert.deepEqual(parsePrompts('```json\n{"prompts":["x"]}\n```'), ['x']);
  assert.deepEqual(parsePrompts('["p1","p2"]'), ['p1', 'p2']);
  assert.deepEqual(parsePrompts('1. first one\n2) second\n- third'), ['first one', 'second', 'third']);
  const sys = systemPrompt('video', 'dialogue_scene', 'en', 3);
  assert.match(sys, /Category: dialogue_scene/);
  assert.match(sys, /3 clearly different prompts/);
  assert.match(sys, /@Name/);
  assert.match(systemPrompt('image', 'nope', 'same', 1), /Category: default[\s\S]*same language/);
});

test('HTTP: prompt assistant keeps tags and @characters, reports missing setup', async () => {
  const { providers, settings, queue, chars } = await setup();
  chars.upsert({ name: 'Mai', notes: 'short black hair', voice: '', images: [] });
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const ui = { 'Content-Type': 'application/json', 'x-studio-ui': '1' };
  const post = (body: unknown, path = '/api/prompts/write', headers: Record<string, string> = ui) =>
    fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  try {
    // no key anywhere and mock not chosen → clear 400
    let r = await post({ ideas: 'a cat' });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { error: string }).error, /Cài đặt/);

    // the meta endpoint lists categories for the UI
    const meta = (await (await fetch(`${base}/api/meta`)).json()) as { llm: { current: unknown; categories: { image: { id: string }[] } } };
    assert.equal(meta.llm.current, null);
    assert.ok(meta.llm.categories.image.some((c) => c.id === 'character_sheet'));

    r = await post({ ideas: 'cô gái đi mưa [8s] [9:16]\n# ghi chú\n@mai gặp @Ghost [x2]', target: 'video', category: 'cinematic_narrative', provider: 'mock', model: 'mock-llm' });
    assert.equal(r.status, 200);
    let out = (await r.json()) as { prompts: string[]; warnings: string[]; provider: string };
    assert.equal(out.prompts.length, 2);
    assert.equal(out.prompts[0], 'cô gái đi mưa (cinematic_narrative, variant 1, 0 images) [8s] [9:16]');
    assert.match(out.prompts[1], /@mai gặp @Ghost .* \[x2\]$/);
    assert.ok(out.warnings.some((w) => w.includes('@Ghost')));

    // variants from one idea, with an image for the model to look at; via the agent API
    const up = await fetch(`${base}/api/v1/uploads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey },
      body: JSON.stringify({ files: [{ name: 'p.png', data: Buffer.from('fake').toString('base64') }] }),
    });
    const [img] = (await up.json()) as { path: string }[];
    r = await post({ ideas: 'perfume bottle', mode: 'variants', count: 3, refs: [img.path], provider: 'mock', model: 'mock-llm' }, '/api/v1/prompts/write', {
      'Content-Type': 'application/json',
      'X-API-Key': settings.apiKey,
    });
    out = (await r.json()) as { prompts: string[]; warnings: string[]; provider: string };
    assert.deepEqual(out.prompts, ['perfume bottle (default, variant 1, 1 images)', 'perfume bottle (default, variant 2, 1 images)', 'perfume bottle (default, variant 3, 1 images)']);

    // a blocked line does not sink the others
    r = await post({ ideas: 'ok line\nbad !policy', provider: 'mock', model: 'mock-llm' });
    out = (await r.json()) as { prompts: string[]; warnings: string[]; provider: string };
    assert.equal(out.prompts.length, 1);
    assert.ok(out.warnings.some((w) => w.startsWith('Dòng 2')));

    // settings choose the default LLM
    r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: ui, body: JSON.stringify({ llm: { provider: 'mock', model: 'mock-llm' } }) });
    assert.equal(((await r.json()) as { llm: { provider: string } }).llm.provider, 'mock');
    r = await post({ ideas: 'x' });
    assert.equal(((await r.json()) as { provider: string }).provider, 'mock');
    r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: ui, body: JSON.stringify({ llm: { provider: 'local', model: 'x' } }) });
    assert.equal(r.status, 400);
    r = await post({ ideas: 'x', refs: ['../etc/passwd'] });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
  }
});

// ---------- Story Machine ----------

test('srt: parse tags and odd spacing, write back, cues follow real clip lengths', async () => {
  const { parseSrt, toSrt, cuesFromDurations, snapSeconds } = await import('./story.ts');
  const cues = parseSrt('﻿1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Xin chào</i>\r\nthế giới\r\n\r\n2\n00:00:04.2 --> 00:00:06,000\n{\\an8}Dòng hai\n\n3\n00:00:07,000 --> 00:00:08,000\n\n');
  assert.deepEqual(cues, [
    { start: 1, end: 3.5, text: 'Xin chào thế giới' },
    { start: 4.2, end: 6, text: 'Dòng hai' },
  ]);
  assert.equal(toSrt(cuesFromDurations(['a', 'b'], [2.04, 8])), '1\n00:00:00,000 --> 00:00:02,040\na\n\n2\n00:00:02,040 --> 00:00:10,040\nb\n');
  assert.equal(snapSeconds(5, [4, 6, 8]), 6);
  assert.equal(snapSeconds(10, [4, 6, 8]), 8);
  assert.equal(snapSeconds(3.4), 3);
});

test('story plan: topic, script and srt sources through the LLM', async () => {
  const { providers, settings, queue, chars } = await setup();
  const { planStory } = await import('./story.ts');
  chars.upsert({ name: 'Bo', notes: 'small robot', voice: '', images: [] });
  const deps = {
    providers,
    settings,
    characters: chars,
    loadImage: async () => ({ path: 'x', mimeType: 'image/png', data: Buffer.alloc(0) }),
    withCredential: <T,>(p: string, fn: (c: string) => Promise<T>) => queue.withCredential(p, fn),
  };
  const llm = { provider: 'mock', model: 'mock-llm' };
  let b = await planStory({ source: 'topic', text: '@Bo tìm đường về nhà', scenes: 4, seconds: 6, ...llm }, deps);
  assert.equal(b.scenes.length, 4);
  assert.equal(b.scenes[0].seconds, 6);
  assert.match(b.scenes[0].image, /@Bo/);
  b = await planStory({ source: 'script', text: 'Ngày xưa có một con robot. Nó lạc đường!\nRồi nó về nhà.', ...llm }, deps);
  assert.deepEqual(b.scenes.map((s) => s.text), ['Ngày xưa có một con robot.', 'Nó lạc đường!', 'Rồi nó về nhà.']);
  b = await planStory({ source: 'srt', text: '1\n00:00:00,000 --> 00:00:02,500\nMột\n\n2\n00:00:02,500 --> 00:00:09,000\nHai', ...llm }, deps);
  assert.deepEqual(b.scenes.map((s) => [s.text, s.seconds]), [['Một', 2.5], ['Hai', 6.5]]);
  assert.equal(b.scenes[1].video, 'camera moves, scene 2: Hai');
  await assert.rejects(planStory({ source: 'srt', text: 'not a subtitle', ...llm }, deps), /phụ đề/);
  await queue.close();
});

test('story render: image → video per scene, join, then subtitles on real clip lengths', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { queue, chars, settings } = await setup();
  const { composeStory } = await import('./story.ts');
  const { probe } = await import('./providers/local.ts');
  const { batchId, jobs } = composeStory(
    {
      title: 'Thử',
      scenes: [
        { text: 'Cảnh một', image: 'red room', video: 'slow push in || bad', seconds: 3 },
        { text: 'Cảnh hai', image: 'blue sky', video: 'pan left', seconds: 9 },
      ],
      image: { provider: 'mock', model: 'mock-image' },
      video: { provider: 'mock', model: 'mock-video', params: { aspectRatio: '16:9' } },
      subtitles: { enabled: true, fontSize: 20 },
    },
    chars,
    () => [2, 4],
  );
  assert.deepEqual(jobs.map((j) => j.kind), ['image', 'video', 'image', 'video', 'tool', 'tool']);
  assert.equal(jobs[1].params.durationSeconds, 4); // 3 s snapped to the model's 2/4
  assert.equal(jobs[3].params.durationSeconds, 4);
  assert.equal(jobs[1].prompt, 'slow push in | bad');
  assert.deepEqual(jobs[5].deps.map((d) => d.jobId), [jobs[4].tempId, jobs[1].tempId, jobs[3].tempId]);
  queue.addBatch(jobs);
  await waitBatch(queue, batchId, 90_000);
  const list = queue.list({ batchId });
  assert.ok(list.every((j) => j.status === 'done'), JSON.stringify(list.map((j) => [j.model, j.status, j.error])));
  const sub = list.find((j) => j.model === 'subtitles')!;
  assert.equal(sub.outputs.length, 2);
  const [video, srt] = sub.outputs.map((o) => resolveFile(o, settings.outputDir));
  assert.match(srt, /\.srt$/);
  assert.equal(fs.readFileSync(srt, 'utf8'), '1\n00:00:00,000 --> 00:00:04,000\nCảnh một\n\n2\n00:00:04,000 --> 00:00:08,000\nCảnh hai\n');
  const meta = await probe(video);
  assert.ok(meta.duration > 7.5 && meta.duration < 8.6, `duration ${meta.duration}`);
  assert.ok(meta.hasAudio);
  // one scene: no join job, subtitles read the single clip
  const one = composeStory({ scenes: [{ text: 'x', image: 'a', video: 'b', seconds: 2 }], mode: 'video', video: { provider: 'mock', model: 'mock-video' } }, chars, () => undefined);
  assert.deepEqual(one.jobs.map((j) => j.model), ['mock-video', 'subtitles']);
  assert.throws(() => composeStory({ scenes: [], video: { provider: 'mock', model: 'mock-video' } }, chars, () => undefined), /chưa có cảnh/);
  await queue.close();
});

test('HTTP: story plan and render endpoints', async () => {
  const { providers, settings, queue, chars } = await setup();
  queue.pause();
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  try {
    let r = await fetch(`${base}/story/plan`, { method: 'POST', headers: h, body: JSON.stringify({ source: 'topic', text: 'mèo đi lạc', scenes: 2, provider: 'mock', model: 'mock-llm' }) });
    assert.equal(r.status, 200);
    const plan = (await r.json()) as { title: string; scenes: unknown[] };
    assert.equal(plan.scenes.length, 2);
    r = await fetch(`${base}/story/render`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ ...plan, image: { provider: 'mock', model: 'mock-image' }, video: { provider: 'mock', model: 'mock-video' } }),
    });
    assert.equal(r.status, 201);
    const out = (await r.json()) as { batchId: string; jobs: { model: string }[] };
    assert.equal(out.jobs.at(-1)!.model, 'subtitles');
    r = await fetch(`${base}/story/render`, { method: 'POST', headers: h, body: JSON.stringify({ scenes: plan.scenes, video: { provider: 'mock', model: 'mock-video' } }) });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { error: string }).error, /ảnh/);
  } finally {
    server.close();
    await queue.close();
  }
});

// ---------- slideshow ----------

test('slideshow timeline: pictures follow cues, gaps stay on the previous picture', async () => {
  const { slideTimeline, frameSize } = await import('./providers/local.ts');
  const cues = [
    { start: 1, end: 3, text: 'a' },
    { start: 4, end: 6, text: 'b' },
    { start: 6, end: 9, text: 'c' },
    { start: 9, end: 10, text: 'd' },
  ];
  assert.deepEqual(slideTimeline(4, cues, 4), [
    { item: 0, start: 0, end: 4 },
    { item: 1, start: 4, end: 6 },
    { item: 2, start: 6, end: 9 },
    { item: 3, start: 9, end: 10.5 },
  ]);
  // two pictures over four cues: each picture covers two cues, merged into one segment
  assert.deepEqual(slideTimeline(2, cues, 4), [
    { item: 0, start: 0, end: 6 },
    { item: 1, start: 6, end: 10.5 },
  ]);
  assert.deepEqual(slideTimeline(2, [], 3), [
    { item: 0, start: 0, end: 3 },
    { item: 1, start: 3, end: 6 },
  ]);
  assert.deepEqual(frameSize('9:16', 720), { W: 720, H: 1280 });
  assert.deepEqual(frameSize('16:9', 1080), { W: 1920, H: 1080 });
  assert.deepEqual(frameSize('1:1', 720), { W: 720, H: 720 });
});

test('HTTP: slideshow from pictures, a subtitle file and a voice-over', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { providers, settings, queue, chars } = await setup();
  const { probe, run } = await import('./providers/local.ts');
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'slides-'));
  try {
    const files: { name: string; data: string }[] = [];
    for (const [i, color] of ['red', 'blue', 'green'].entries()) {
      const f = path.join(tmp, `${i + 1}.png`);
      await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=${color}:s=400x300`, '-frames:v', '1', f]);
      files.push({ name: `${i + 1}.png`, data: fs.readFileSync(f).toString('base64') });
    }
    const wav = path.join(tmp, 'voice.wav');
    await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', wav]);
    files.push({ name: 'voice.wav', data: fs.readFileSync(wav).toString('base64') });
    const up = (await (await fetch(`${base}/uploads`, { method: 'POST', headers: h, body: JSON.stringify({ files }) })).json()) as { path: string }[];
    const srt = '1\n00:00:00,500 --> 00:00:01,500\nMột\n\n2\n00:00:01,500 --> 00:00:02,500\nHai\n\n3\n00:00:02,500 --> 00:00:03,500\nBa\n';
    let r = await fetch(`${base}/slideshow`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ inputs: up.slice(0, 3).map((u) => u.path), audio: up[3].path, srt, effect: 'mixed', aspectRatio: '9:16', size: 720, fontSize: 16 }),
    });
    assert.equal(r.status, 201);
    const { batchId } = (await r.json()) as { batchId: string };
    await waitBatch(queue, batchId, 60_000);
    const job = queue.list({ batchId })[0];
    assert.equal(job.status, 'done', job.error);
    const [video, srtFile] = job.outputs.map((o) => resolveFile(o, settings.outputDir));
    const meta = await probe(video);
    assert.equal(meta.width, 720);
    assert.equal(meta.height, 1280);
    assert.ok(Math.abs(meta.duration - 4) < 0.15, `duration ${meta.duration}`);
    assert.ok(meta.hasAudio);
    assert.match(fs.readFileSync(srtFile, 'utf8'), /00:00:02,500 --> 00:00:03,500\nBa/);
    // bad input is refused before queueing
    r = await fetch(`${base}/slideshow`, { method: 'POST', headers: h, body: JSON.stringify({ inputs: [up[3].path] }) });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/slideshow`, { method: 'POST', headers: h, body: JSON.stringify({ inputs: [up[0].path], srt: 'nonsense' }) });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('timeline: layout with crossfade, split, auto fit both ways, validation', async () => {
  const tl = await import('./timeline.ts');
  const base = { audio: [], subtitles: [], aspectRatio: '16:9', size: 720 as const, fontSize: 18, burnSubtitles: true };
  const clips = [
    { id: 'a', src: 'uploads/a.mp4', in: 1, out: 5, duration: 10 },
    { id: 'b', src: 'uploads/b.png', in: 0, out: 3, duration: 0 },
    { id: 'c', src: 'uploads/c.mp4', in: 0, out: 2, duration: 2 },
  ];
  let p = { ...base, clips, transition: { type: 'none' as const, duration: 0.5 } };
  assert.deepEqual(tl.layoutClips(p), { starts: [0, 4, 7], total: 9, overlap: 0 });
  // crossfade overlaps neighbours; capped at half the shortest clip
  p = { ...p, transition: { type: 'crossfade' as const, duration: 5 } } as never;
  const lay = tl.layoutClips(p);
  assert.ok(Math.abs(lay.overlap - 0.99) < 1e-9);
  assert.ok(Math.abs(lay.total - (9 - 2 * 0.99)) < 1e-9);
  // split at timeline 2s → clip a becomes 1..3 and 3..5
  const split = tl.splitClip({ ...p, transition: { type: 'none', duration: 0 } }, 'a', 2, 'a2');
  assert.deepEqual(split.slice(0, 2).map((c) => [c.id, c.in, c.out]), [['a', 1, 3], ['a2', 3, 5]]);
  assert.equal(tl.splitClip(p, 'a', 0.05, 'x'), p.clips, 'too close to the edge: no split');
  // subtitles follow clips
  const cues = [
    { id: '1', start: 0, end: 1, text: 'một' },
    { id: '2', start: 1, end: 2, text: 'hai' },
    { id: '3', start: 2, end: 3, text: 'ba' },
    { id: '4', start: 3, end: 4.5, text: 'bốn' },
  ];
  const fitted = tl.fitSubtitlesToClips({ ...base, clips, subtitles: cues, transition: { type: 'none', duration: 0 } });
  assert.deepEqual(fitted.map((c) => [c.start, c.end]), [[0, 4], [4, 7], [7, 9], [9, 10.5]]);
  // clips follow subtitles: video trimmed but never past its source, image takes any length
  const sub2 = [
    { id: '1', start: 0.5, end: 2, text: 'x' },
    { id: '2', start: 6, end: 8, text: 'y' },
    { id: '3', start: 15, end: 20, text: 'z' },
  ];
  const fc = tl.fitClipsToSubtitles({ ...base, clips, subtitles: sub2, transition: { type: 'none', duration: 0 } });
  assert.deepEqual(fc.map((c) => [c.in, c.out]), [[1, 7], [0, 9], [0, 2]]);
  assert.equal(tl.validateProject({ ...base, clips: [], transition: { type: 'none', duration: 0 } }), 'Timeline chưa có clip nào');
  assert.match(tl.validateProject({ ...base, clips: [{ id: 'x', src: 'a.mp4', in: 0, out: 12, duration: 10 }], transition: { type: 'none', duration: 0 } })!, /vượt quá/);
  assert.equal(tl.validateProject({ ...base, clips, transition: { type: 'none', duration: 0 } }), null);
});

test('HTTP: timeline render with trim, a still image, crossfade, music and subtitles', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { providers, settings, queue, chars } = await setup();
  const { probe, run } = await import('./providers/local.ts');
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-'));
  try {
    const mk = async (name: string, args: string[]) => {
      const f = path.join(tmp, name);
      await run('ffmpeg', ['-y', ...args, f]);
      return { name, data: fs.readFileSync(f).toString('base64') };
    };
    const files = [
      // 4 s video with sound, 640x360
      await mk('a.mp4', ['-f', 'lavfi', '-i', 'testsrc=s=640x360:d=4:r=25', '-f', 'lavfi', '-i', 'sine=f=300:d=4', '-shortest', '-pix_fmt', 'yuv420p']),
      // 3 s portrait video without sound
      await mk('b.mp4', ['-f', 'lavfi', '-i', 'color=c=blue:s=360x640:d=3:r=30', '-pix_fmt', 'yuv420p']),
      await mk('c.png', ['-f', 'lavfi', '-i', 'color=c=red:s=400x400', '-frames:v', '1']),
      await mk('music.wav', ['-f', 'lavfi', '-i', 'sine=f=500:d=10']),
    ];
    const up = (await (await fetch(`${base}/uploads`, { method: 'POST', headers: h, body: JSON.stringify({ files }) })).json()) as { path: string }[];
    let r = await fetch(`${base}/probe?path=${encodeURIComponent(up[0].path)}`, { headers: h });
    const pa = (await r.json()) as { kind: string; duration: number; hasAudio: boolean };
    assert.equal(pa.kind, 'video');
    assert.ok(Math.abs(pa.duration - 4) < 0.1 && pa.hasAudio);
    r = await fetch(`${base}/probe?path=${encodeURIComponent(up[2].path)}`, { headers: h });
    assert.equal(((await r.json()) as { kind: string }).kind, 'image');

    const project = {
      clips: [
        { id: '1', src: up[0].path, in: 1, out: 3.5, duration: 4 },
        { id: '2', src: up[1].path, in: 0, out: 2, duration: 3, volume: 1 },
        { id: '3', src: up[2].path, in: 0, out: 2, duration: 0 },
      ],
      audio: [{ id: 'm', src: up[3].path, start: 1, in: 2, volume: 0.5, duration: 10 }],
      subtitles: [
        { id: 's1', start: 0, end: 2, text: 'Xin chào' },
        { id: 's2', start: 2, end: 5.5, text: 'Tạm biệt' },
      ],
      transition: { type: 'crossfade', duration: 0.5 },
      aspectRatio: '16:9',
      size: 720,
      fontSize: 18,
      burnSubtitles: true,
    };
    r = await fetch(`${base}/timeline/render`, { method: 'POST', headers: h, body: JSON.stringify({ project }) });
    assert.equal(r.status, 201, await r.clone().text());
    const { batchId } = (await r.json()) as { batchId: string };
    await waitBatch(queue, batchId, 90_000);
    const job = queue.list({ batchId })[0];
    assert.equal(job.status, 'done', job.error);
    assert.equal(job.inputs?.length, 4);
    const [video, srtFile] = job.outputs.map((o) => resolveFile(o, settings.outputDir));
    const meta = await probe(video);
    assert.equal(meta.width, 1280);
    assert.equal(meta.height, 720);
    // 2.5 + 2 + 2 - 2 × 0.5 crossfade = 5.5 s
    assert.ok(Math.abs(meta.duration - 5.5) < 0.15, `duration ${meta.duration}`);
    assert.ok(meta.hasAudio);
    assert.match(fs.readFileSync(srtFile, 'utf8'), /Tạm biệt/);

    // cut + fade, no subtitles: plain join
    r = await fetch(`${base}/timeline/render`, {
      method: 'POST',
      headers: h,
      body: JSON.stringify({ project: { ...project, subtitles: [], audio: [], transition: { type: 'fade', duration: 0.3 }, aspectRatio: '9:16' } }),
    });
    const b2 = ((await r.json()) as { batchId: string }).batchId;
    await waitBatch(queue, b2, 90_000);
    const j2 = queue.list({ batchId: b2 })[0];
    assert.equal(j2.status, 'done', j2.error);
    assert.equal(j2.outputs.length, 1);
    const m2 = await probe(resolveFile(j2.outputs[0], settings.outputDir));
    assert.deepEqual([m2.width, m2.height], [720, 1280]);
    assert.ok(Math.abs(m2.duration - 6.5) < 0.15, `duration ${m2.duration}`);

    // bad projects are refused before queueing
    r = await fetch(`${base}/timeline/render`, { method: 'POST', headers: h, body: JSON.stringify({ project: { ...project, clips: [{ ...project.clips[0], out: 9 }] } }) });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/timeline/render`, { method: 'POST', headers: h, body: JSON.stringify({ project: { ...project, clips: [{ ...project.clips[0], src: up[3].path }] } }) });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('HTTP: upscale images and videos with ffmpeg and with a Real-ESRGAN program', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { providers, settings, queue, chars } = await setup();
  const { probe, run } = await import('./providers/local.ts');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'up-'));
  // Stand-in with the same command line as realesrgan-ncnn-vulkan (-i -o -n -s -f), scaling with ffmpeg.
  const fake = path.join(tmp, 'fake-esrgan.sh');
  fs.writeFileSync(
    fake,
    `#!/bin/sh
while [ $# -gt 0 ]; do case "$1" in -i) IN="$2"; shift;; -o) OUT="$2"; shift;; -s) S="$2"; shift;; -n) N="$2"; shift;; esac; shift; done
[ -z "$IN" ] && exit 0
echo "$N" >> "${tmp}/models.txt"
if [ -d "$IN" ]; then for f in "$IN"/*.png; do ffmpeg -loglevel error -y -i "$f" -vf "scale=iw*$S:ih*$S" "$OUT/$(basename "$f")" || exit 1; done
else ffmpeg -loglevel error -y -i "$IN" -vf "scale=iw*$S:ih*$S" "$OUT" || exit 1; fi
`,
  );
  fs.chmodSync(fake, 0o755);
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  const old = process.env.REALESRGAN_PATH;
  try {
    const mk = async (name: string, args: string[]) => {
      const f = path.join(tmp, name);
      await run('ffmpeg', ['-y', ...args, f]);
      return { name, data: fs.readFileSync(f).toString('base64') };
    };
    const files = [
      await mk('small.png', ['-f', 'lavfi', '-i', 'testsrc=s=160x90', '-frames:v', '1']),
      await mk('small.mp4', ['-f', 'lavfi', '-i', 'testsrc=s=160x90:d=1:r=10', '-f', 'lavfi', '-i', 'sine=d=1', '-shortest', '-pix_fmt', 'yuv420p']),
    ];
    const up = (await (await fetch(`${base}/uploads`, { method: 'POST', headers: h, body: JSON.stringify({ files }) })).json()) as { path: string }[];
    const inputs = up.map((u) => u.path);
    const go = async (body: object) => {
      const r = await fetch(`${base}/tools`, { method: 'POST', headers: h, body: JSON.stringify({ op: 'upscale', inputs, ...body }) });
      assert.equal(r.status, 201, await r.clone().text());
      const { batchId } = (await r.json()) as { batchId: string };
      await waitBatch(queue, batchId, 90_000);
      const jobs = queue.list({ batchId });
      for (const j of jobs) assert.equal(j.status, 'done', j.error);
      return Promise.all(jobs.map((j) => probe(resolveFile(j.outputs[0], settings.outputDir))));
    };
    // ffmpeg engine
    let [img, vid] = await go({ engine: 'ffmpeg', scale: 3 });
    assert.deepEqual([img.width, img.height], [480, 270]);
    assert.deepEqual([vid.width, vid.height], [480, 270]);
    assert.ok(vid.hasAudio);

    // Real-ESRGAN missing → clear 400
    process.env.REALESRGAN_PATH = path.join(tmp, 'nope');
    let r = await fetch(`${base}/tools`, { method: 'POST', headers: h, body: JSON.stringify({ op: 'upscale', inputs, engine: 'realesrgan' }) });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { error: string }).error, /REALESRGAN_PATH/);

    // The stand-in is a POSIX shell script, which Windows cannot execute directly.
    if (process.platform === 'win32') return;

    // x4plus works at 4× and is resized to the 2× asked for; frames of the video go through as a folder
    process.env.REALESRGAN_PATH = fake;
    const models = (await (await fetch(`${base}/models`, { headers: h })).json()) as { id: string; models: { id: string; engines?: string[] }[] }[];
    assert.deepEqual(models.find((p) => p.id === 'local')!.models.find((m) => m.id === 'upscale')!.engines, ['realesrgan', 'ffmpeg']);
    [img, vid] = await go({ engine: 'realesrgan', scale: 2, model: 'realesrgan-x4plus-anime' });
    assert.deepEqual([img.width, img.height], [320, 180]);
    assert.deepEqual([vid.width, vid.height], [320, 180]);
    assert.ok(vid.hasAudio);
    assert.ok(Math.abs(vid.duration - 1) < 0.15, `duration ${vid.duration}`);
    assert.match(fs.readFileSync(path.join(tmp, 'models.txt'), 'utf8'), /realesrgan-x4plus-anime/);
    r = await fetch(`${base}/tools`, { method: 'POST', headers: h, body: JSON.stringify({ op: 'upscale', inputs, model: 'bogus' }) });
    assert.equal(r.status, 400);
  } finally {
    if (old === undefined) delete process.env.REALESRGAN_PATH;
    else process.env.REALESRGAN_PATH = old;
    server.close();
    await queue.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('voice: sentences, long text chunks, request checks', async () => {
  const v = await import('./voice.ts');
  assert.deepEqual(v.splitSentences('Xin chào! Bạn khỏe không? Tôi khỏe… "Thật à?" Vâng'), ['Xin chào!', 'Bạn khỏe không?', 'Tôi khỏe…', '"Thật à?"', 'Vâng']);
  const long = 'Một câu ngắn. ' + 'chữ '.repeat(40).trim() + ', thêm nữa ' + 'từ '.repeat(30).trim() + '.';
  const parts = v.chunkText(long, 80);
  assert.ok(parts.every((p) => p.length <= 81), parts.join(' | '));
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), long.replace(/\s+/g, ' '));
  assert.deepEqual(v.voiceLines({ provider: 'x', model: 'y', text: 'A một. B hai.\n\n  C ba  \n', split: 'sentence' }), ['A một.', 'B hai.', 'C ba']);
  const model = { id: 'm', label: 'M', kind: 'audio' as const, voices: ['A', 'B'], speeds: true, supportsStyle: false, maxChars: 100 };
  const r = v.composeVoice({ provider: 'mock', model: 'm', text: 'một\nhai\nba', voice: 'B', speed: 1.5, style: 'vui', gap: 0.5 }, model, 'b1');
  assert.equal(r.jobs.length, 4);
  assert.deepEqual(r.jobs[0].params, { voice: 'B', speed: 1.5 }, 'style dropped: model does not take it');
  assert.deepEqual(r.jobs[3].tool, { op: 'audioJoin', gap: 0.5, cues: ['một', 'hai', 'ba'] });
  assert.equal(v.composeVoice({ provider: 'mock', model: 'm', text: 'một\nhai', join: false }, model, 'b2').jobs.length, 2);
  assert.throws(() => v.composeVoice({ provider: 'mock', model: 'm', text: 'x', voice: 'Z' }, model, 'b3'), /Giọng "Z"/);
  assert.throws(() => v.composeVoice({ provider: 'mock', model: 'm', text: '  \n ' }, model, 'b4'), /Chưa có nội dung/);
  assert.throws(() => v.composeVoice({ provider: 'mock', model: 'm', text: 'x', speed: 9 }, model, 'b5'), /Tốc độ/);
});

test('HTTP: voice batch, join with pauses and an srt on real clip lengths', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { providers, settings, queue, chars } = await setup();
  const { probe } = await import('./providers/local.ts');
  const { parseSrt } = await import('./srt.ts');
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  try {
    const models = (await (await fetch(`${base}/models`, { headers: h })).json()) as { id: string; models: { id: string; modes: string[]; voices?: string[] }[] }[];
    const tts = models.find((p) => p.id === 'mock')!.models.find((m) => m.id === 'mock-tts')!;
    assert.deepEqual(tts.modes, ['text']);
    assert.deepEqual(tts.voices, ['Trầm', 'Cao']);
    // 5 words = 2 s, 10 words = 4 s at speed 1 (mock reads 2.5 words per second)
    const text = 'một hai ba bốn năm\nmột hai ba bốn năm sáu bảy tám chín mười';
    let r = await fetch(`${base}/voice`, { method: 'POST', headers: h, body: JSON.stringify({ provider: 'mock', model: 'mock-tts', text, voice: 'Cao', gap: 0.5 }) });
    assert.equal(r.status, 201, await r.clone().text());
    const { batchId, lines } = (await r.json()) as { batchId: string; lines: number };
    assert.equal(lines, 2);
    await waitBatch(queue, batchId, 60_000);
    const jobs = queue.list({ batchId }).sort((a, b) => a.index - b.index);
    for (const j of jobs) assert.equal(j.status, 'done', j.error);
    assert.match(jobs[0].outputs[0], /\.wav$/);
    const [mp3, srt] = jobs[2].outputs.map((o) => resolveFile(o, settings.outputDir));
    assert.match(mp3, /\.mp3$/);
    const meta = await probe(mp3);
    assert.ok(Math.abs(meta.duration - 6.5) < 0.15, `duration ${meta.duration}`);
    const cues = parseSrt(fs.readFileSync(srt, 'utf8'));
    assert.equal(cues.length, 2);
    assert.ok(Math.abs(cues[0].end - 2) < 0.05 && Math.abs(cues[1].start - 2.5) < 0.05 && Math.abs(cues[1].end - 6.5) < 0.1, JSON.stringify(cues));
    // checks before queueing
    r = await fetch(`${base}/voice`, { method: 'POST', headers: h, body: JSON.stringify({ provider: 'mock', model: 'mock-image', text: 'x' }) });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/voice`, { method: 'POST', headers: h, body: JSON.stringify({ provider: 'mock', model: 'mock-tts', text: 'x', voice: 'nope' }) });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/voice`, { method: 'POST', headers: h, body: JSON.stringify({ provider: 'nope', model: 'mock-tts', text: 'x' }) });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
  }
});

test('story render with voice-over and music: voices start with their scenes, length kept', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { queue, chars, settings, providers } = await setup();
  const { composeStory } = await import('./story.ts');
  const { probe, run } = await import('./providers/local.ts');
  const tts = providers.get('mock')!.models.find((m) => m.id === 'mock-tts')!;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mix-'));
  const music = path.join(resolveFile('uploads/x', settings.outputDir), '..', 'music-test.wav');
  await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=f=800:d=1.5', music]);
  try {
    const { batchId, jobs } = composeStory(
      {
        scenes: [
          { text: 'một hai ba', image: 'a', video: 'red', seconds: 4 },
          { text: '', image: 'b', video: 'blue', seconds: 4 },
          { text: 'bốn năm sáu bảy tám', image: 'c', video: 'green', seconds: 4 },
        ],
        mode: 'video',
        video: { provider: 'mock', model: 'mock-video' },
        subtitles: { enabled: true },
        voice: { provider: 'mock', model: 'mock-tts', voice: 'Cao', style: 'vui' },
        music: { path: 'uploads/music-test.wav', volume: 0.2 },
      },
      chars,
      () => [2, 4],
      tts,
    );
    assert.deepEqual(jobs.map((j) => j.model), ['mock-video', 'mock-video', 'mock-video', 'concat', 'subtitles', 'mock-tts', 'mock-tts', 'storyMix']);
    const mix = jobs[7];
    assert.deepEqual(mix.tool?.storyMix, { music: true, scenes: 3, voiceAt: [0, 2], videoVolume: 0.3, voiceVolume: 1, musicVolume: 0.2 });
    assert.deepEqual(mix.inputs, ['uploads/music-test.wav']);
    assert.deepEqual(mix.deps.map((d) => d.jobId), [jobs[4], jobs[0], jobs[1], jobs[2], jobs[5], jobs[6]].map((j) => j.tempId));
    assert.deepEqual(jobs[5].params, { voice: 'Cao', style: 'vui' });
    queue.addBatch(jobs);
    await waitBatch(queue, batchId, 90_000);
    const list = queue.list({ batchId });
    assert.ok(list.every((j) => j.status === 'done'), JSON.stringify(list.map((j) => [j.model, j.status, j.error])));
    const out = list.find((j) => j.model === 'storyMix')!;
    const meta = await probe(resolveFile(out.outputs[0], settings.outputDir));
    assert.ok(Math.abs(meta.duration - 12) < 0.3, `duration ${meta.duration}`);
    assert.ok(meta.hasAudio);
    // voice 2 (scene 3) is 2 s long and starts at 8 s: loud tone there, the scene's own sound turned down elsewhere
    const vol = async (ss: number) => {
      const r = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(ss), '-t', '1', '-i', resolveFile(out.outputs[0], settings.outputDir), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
      return Number(r.stderr.match(/mean_volume: (-?[\d.]+) dB/)?.[1]);
    };
    const during = await vol(8.3);
    const after = await vol(10.8);
    assert.ok(during > after + 3, `voice ${during} dB vs scene sound ${after} dB`);
    assert.throws(() => composeStory({ scenes: [{ text: '', image: 'a', video: 'b', seconds: 2 }], mode: 'video', video: { provider: 'mock', model: 'mock-video' }, voice: { provider: 'mock', model: 'mock-tts' } }, chars, () => undefined, tts), /lời dẫn/);
  } finally {
    await queue.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(music, { force: true });
  }
});

test('cuts: time parsing and every slice mode', async () => {
  const c = await import('./cuts.ts');
  assert.equal(c.parseTime('75'), 75);
  assert.equal(c.parseTime('1:15.5'), 75.5);
  assert.equal(c.parseTime('0:01:15,25'), 75.25);
  assert.equal(c.parseTime('1:2:3:4'), null);
  assert.equal(c.parseTime('abc'), null);
  assert.deepEqual(c.sliceRanges({ mode: 'every', everySeconds: 4 }, 10), [[0, 4], [4, 8], [8, 10]]);
  assert.deepEqual(c.sliceRanges({ mode: 'parts', count: 4 }, 10), [[0, 2.5], [2.5, 5], [5, 7.5], [7.5, 10]]);
  assert.deepEqual(c.sliceRanges({ mode: 'timestamps', text: '0:07, 3 ; 3 99' }, 10), [[0, 3], [3, 7], [7, 10]]);
  assert.deepEqual(c.sliceRanges({ mode: 'ranges', text: '0:01-0:03\n5 – 20' }, 10), [[1, 3], [5, 10]]);
  assert.throws(() => c.sliceRanges({ mode: 'ranges', text: '5-2' }, 10), /không hợp lệ/);
  assert.throws(() => c.sliceRanges({ mode: 'ranges', text: '12-15' }, 10), /sau khi video kết thúc/);
  assert.throws(() => c.sliceRanges({ mode: 'timestamps', text: 'x' }, 10), /không hợp lệ/);
  const r1 = c.sliceRanges({ mode: 'random', count: 6, minSeconds: 1, maxSeconds: 2, seed: 7 }, 30);
  assert.equal(r1.length, 6);
  assert.ok(r1.every(([a, b]) => a >= 0 && b <= 30 && b - a >= 0.999 && b - a <= 2.001));
  assert.deepEqual(c.sliceRanges({ mode: 'random', count: 6, minSeconds: 1, maxSeconds: 2, seed: 7 }, 30), r1, 'same seed, same clips');
});

test('HTTP: slice by parts and ranges, frames by count and scene, join with trims and crossfade', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { providers, settings, queue, chars } = await setup();
  const { probe, run } = await import('./providers/local.ts');
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuts-'));
  try {
    const mk = async (name: string, args: string[]) => {
      const f = path.join(tmp, name);
      await run('ffmpeg', ['-y', ...args, f]);
      return { name, data: fs.readFileSync(f).toString('base64') };
    };
    // 6 s: 2 s white, 2 s black, 2 s yellow → two scene changes
    const files = [
      await mk('rgb.mp4', ['-f', 'lavfi', '-i', 'color=c=white:s=320x180:d=2:r=25', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:d=2:r=25', '-f', 'lavfi', '-i', 'color=c=yellow:s=320x180:d=2:r=25', '-f', 'lavfi', '-i', 'sine=d=6', '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]', '-map', '3:a', '-shortest', '-pix_fmt', 'yuv420p']),
      await mk('b.mp4', ['-f', 'lavfi', '-i', 'testsrc=s=320x180:d=4:r=25', '-pix_fmt', 'yuv420p']),
    ];
    const up = (await (await fetch(`${base}/uploads`, { method: 'POST', headers: h, body: JSON.stringify({ files }) })).json()) as { path: string }[];
    const go = async (body: object) => {
      const r = await fetch(`${base}/tools`, { method: 'POST', headers: h, body: JSON.stringify(body) });
      assert.equal(r.status, 201, await r.clone().text());
      const { batchId } = (await r.json()) as { batchId: string };
      await waitBatch(queue, batchId, 90_000);
      const jobs = queue.list({ batchId });
      for (const j of jobs) assert.equal(j.status, 'done', j.error);
      return jobs.flatMap((j) => j.outputs).map((o) => resolveFile(o, settings.outputDir));
    };
    let outs = await go({ op: 'slice', inputs: [up[0].path], slice: { mode: 'parts', count: 3 } });
    assert.equal(outs.length, 3);
    for (const o of outs) assert.ok(Math.abs((await probe(o)).duration - 2) < 0.15);
    outs = await go({ op: 'slice', inputs: [up[0].path], slice: { mode: 'ranges', text: '0:00.5-0:01.5, 4-9' } });
    assert.deepEqual(await Promise.all(outs.map(async (o) => Math.round((await probe(o)).duration))), [1, 2]);
    outs = await go({ op: 'frames', inputs: [up[0].path], frames: { mode: 'count', count: 4 } });
    assert.equal(outs.length, 4);
    outs = await go({ op: 'frames', inputs: [up[0].path], frames: { mode: 'scene', threshold: 0.3 } });
    assert.equal(outs.length, 3, 'first frame + 2 scene changes');
    outs = await go({ op: 'concat', inputs: [up[0].path, up[1].path], join: { trimStart: 0.5, trimEnd: 0.5, transition: 'crossfade', duration: 0.5 } });
    const j = await probe(outs[0]);
    // (6 - 1) + (4 - 1) - 0.5 = 7.5 s on the first clip's 16:9 frame (short side 720)
    assert.ok(Math.abs(j.duration - 7.5) < 0.15, `duration ${j.duration}`);
    assert.deepEqual([j.width, j.height], [1280, 720]);
    let r = await fetch(`${base}/tools`, { method: 'POST', headers: h, body: JSON.stringify({ op: 'slice', inputs: [up[0].path], slice: { mode: 'ranges', text: 'abc' } }) });
    assert.equal(r.status, 400);
    r = await fetch(`${base}/tools`, { method: 'POST', headers: h, body: JSON.stringify({ op: 'slice', inputs: [up[0].path], slice: { mode: 'weird' } }) });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('workflow: socket rules, layout, compile batches into jobs and dependencies', async () => {
  const w = await import('./workflow.ts');
  const { compileWorkflow } = await import('./workflowRun.ts');
  const { providers, settings, chars } = await setup();
  const { modelsFor } = await import('./providers/registry.ts');
  const findModel = (p: string, m: string) => (providers.get(p) ? modelsFor(providers.get(p)!, settings).find((x) => x.id === m) : undefined);
  const node = (id: string, type: string, data: Record<string, unknown> = {}) => ({ id, type, x: 0, y: 0, data }) as never;
  const e = (id: string, a: string, as: string, b: string, bs: string) => ({ id, from: { node: a, socket: as }, to: { node: b, socket: bs } });
  let wf: import('./workflow.ts').Workflow = {
    version: 1,
    nodes: [
      node('p', 'batch_prompt', { text: 'một con mèo\nmột con chó\n\n' }),
      node('r', 'reference', { files: ['uploads/ref.png'] }),
      node('img', 'gen_image', { provider: 'mock', model: 'mock-image', prompt: 'phong cách Pixar', params: { aspectRatio: '16:9' } }),
      node('vid', 'gen_video', { provider: 'mock', model: 'mock-video', params: { durationSeconds: 2, count: 3 } }),
      node('last', 'frame_extract'),
      node('vid2', 'gen_video', { provider: 'mock', model: 'mock-video', prompt: 'tiếp tục' }),
      node('j', 'join', { transition: 'crossfade', trimEnd: 0.2 }),
    ],
    edges: [e('1', 'p', 'text', 'img', 'prompt'), e('2', 'r', 'image', 'img', 'refs'), e('3', 'img', 'image', 'vid', 'first'), e('4', 'p', 'text', 'vid', 'prompt'), e('5', 'vid', 'video', 'last', 'video'), e('6', 'last', 'image', 'vid2', 'first'), e('7', 'vid', 'video', 'j', 'videos'), e('8', 'vid2', 'video', 'j', 'videos')],
  };
  assert.deepEqual(w.validateWorkflow(wf), []);
  assert.match(w.canConnect(wf, { node: 'j', socket: 'video' }, { node: 'vid', socket: 'first' })!, /video vào image/);
  assert.match(w.canConnect(wf, { node: 'vid2', socket: 'video' }, { node: 'last', socket: 'video' })!, /vòng/);
  assert.equal(w.canConnect(wf, { node: 'r', socket: 'image' }, { node: 'vid2', socket: 'refs' }), null);
  // a single input replaces its wire
  const re = w.connect(wf, { node: 'r', socket: 'image' }, { node: 'vid', socket: 'first' }, 'x');
  assert.deepEqual(re.edges.filter((x) => x.to.node === 'vid' && x.to.socket === 'first').map((x) => x.id), ['x']);
  assert.deepEqual(w.nodesFor('video', 'input').sort(), ['frame_extract', 'join', 'upscale_video']);
  const pos = w.autoLayout(wf);
  assert.ok(pos.p.x < pos.img.x && pos.img.x < pos.vid.x && pos.vid.x < pos.last.x && pos.last.x < pos.vid2.x && pos.vid2.x < pos.j.x);

  const c = await compileWorkflow(wf, { batchId: 'B', label: 'WF', chars, findModel });
  assert.deepEqual(c.items, { p: 2, r: 1, img: 2, vid: 2, last: 2, vid2: 2, j: 1 });
  const byTag = (t: string) => c.jobs.find((j) => j.tag === t)!;
  assert.equal(c.jobs.length, 7);
  assert.equal(byTag('img#1').prompt, 'một con chó phong cách Pixar');
  assert.deepEqual(byTag('img#0').refs, ['uploads/ref.png']);
  assert.deepEqual(byTag('vid#1').deps, [{ jobId: byTag('img#1').tempId, use: 'firstFrame' }]);
  assert.equal(byTag('vid#1').params.count, undefined, 'one clip per video job');
  assert.deepEqual(byTag('vid2#0').deps, [{ jobId: byTag('vid#0').tempId, use: 'firstFrame', transform: 'lastFrame' }]);
  assert.deepEqual(
    byTag('j#0').deps.map((d) => d.jobId),
    ['vid#0', 'vid#1', 'vid2#0', 'vid2#1'].map((t) => byTag(t).tempId),
  );
  assert.equal(byTag('j#0').tool?.join?.transition, 'crossfade');

  // locked node reuses its files; mismatched batches and missing prompts are refused
  const locked = { ...wf, nodes: wf.nodes.map((n) => (n.id === 'img' ? { ...n, locked: true, result: [['output/a.png'], ['output/b.png']] } : n)) };
  const c2 = await compileWorkflow(locked, { batchId: 'B', label: 'WF', chars, findModel });
  assert.equal(c2.jobs.filter((j) => j.kind === 'image').length, 0);
  assert.equal(c2.jobs.find((j) => j.tag === 'vid#1')!.firstFrame, 'output/b.png');
  wf = { ...wf, nodes: [...wf.nodes, node('p3', 'batch_prompt', { text: 'a\nb\nc' })], edges: [...wf.edges, e('9', 'p3', 'text', 'vid2', 'prompt')] };
  await assert.rejects(compileWorkflow(wf, { batchId: 'B', label: 'WF', chars, findModel }), /số mục khác nhau \(2 và 3\)|số mục khác nhau \(3 và 2\)/);
  await assert.rejects(
    compileWorkflow({ version: 1, nodes: [node('g', 'gen_image', { provider: 'mock', model: 'mock-image' })], edges: [] }, { batchId: 'B', label: 'WF', chars, findModel }),
    /chưa có prompt/,
  );
  await assert.rejects(
    compileWorkflow({ version: 1, nodes: [node('g', 'gen_image', { provider: 'mock', model: 'mock-video', prompt: 'x' })], edges: [] }, { batchId: 'B', label: 'WF', chars, findModel }),
    /không phải model image/,
  );
  // prompt writer: several prompts behave like a batch
  const pw = await compileWorkflow(
    {
      version: 1,
      nodes: [node('w', 'prompt_writer', { idea: 'biển', count: 3 }), node('t', 'tts', { provider: 'mock', model: 'mock-tts', voice: 'Cao' })],
      edges: [e('1', 'w', 'text', 't', 'text')],
    },
    { batchId: 'B', label: 'WF', chars, findModel, writePrompts: async (r) => Array.from({ length: r.count }, (_, i) => `${r.idea} ${i}`) },
  );
  assert.deepEqual(pw.jobs.map((j) => [j.kind, j.prompt, j.params.voice]), [['audio', 'biển 0', 'Cao'], ['audio', 'biển 1', 'Cao'], ['audio', 'biển 2', 'Cao']]);
});

test('HTTP: workflow dry run and run end to end', { skip: !hasFfmpeg && 'ffmpeg missing' }, async () => {
  const { providers, settings, queue, chars } = await setup();
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  try {
    const workflow = {
      version: 1,
      name: 'Thử workflow',
      nodes: [
        { id: 'p', type: 'batch_prompt', x: 0, y: 0, data: { text: 'mèo\nchó' } },
        { id: 'img', type: 'gen_image', x: 0, y: 0, data: { provider: 'mock', model: 'mock-image' } },
        { id: 'vid', type: 'gen_video', x: 0, y: 0, data: { provider: 'mock', model: 'mock-video', params: { durationSeconds: 2 } } },
        { id: 'j', type: 'join', x: 0, y: 0, data: {} },
      ],
      edges: [
        { id: '1', from: { node: 'p', socket: 'text' }, to: { node: 'img', socket: 'prompt' } },
        { id: '2', from: { node: 'p', socket: 'text' }, to: { node: 'vid', socket: 'prompt' } },
        { id: '3', from: { node: 'img', socket: 'image' }, to: { node: 'vid', socket: 'first' } },
        { id: '4', from: { node: 'vid', socket: 'video' }, to: { node: 'j', socket: 'videos' } },
      ],
    };
    let r = await fetch(`${base}/workflow/run`, { method: 'POST', headers: h, body: JSON.stringify({ workflow, dryRun: true }) });
    assert.deepEqual(await r.json(), { jobs: 5, kinds: { image: 2, video: 2, tool: 1 }, items: { p: 2, img: 2, vid: 2, j: 1 } });
    r = await fetch(`${base}/workflow/run`, { method: 'POST', headers: h, body: JSON.stringify({ workflow }) });
    assert.equal(r.status, 200, await r.clone().text());
    const { batchId, jobs } = (await r.json()) as { batchId: string; jobs: { tag: string }[] };
    assert.deepEqual(jobs.map((j) => j.tag), ['img#0', 'img#1', 'vid#0', 'vid#1', 'j#0']);
    await waitBatch(queue, batchId, 90_000);
    const list = queue.list({ batchId });
    assert.ok(list.every((j) => j.status === 'done'), JSON.stringify(list.map((j) => [j.tag, j.status, j.error])));
    assert.equal(list.find((j) => j.tag === 'j#0')!.label, 'Thử workflow');
    r = await fetch(`${base}/workflow/run`, { method: 'POST', headers: h, body: JSON.stringify({ workflow: { ...workflow, edges: workflow.edges.slice(1) } }) });
    assert.equal(r.status, 400);
    assert.match(((await r.json()) as { error: string }).error, /chưa có prompt/);
    r = await fetch(`${base}/workflow/run`, { method: 'POST', headers: h, body: JSON.stringify({ workflow: { ...workflow, nodes: [...workflow.nodes, { id: 'x', type: 'reference', x: 0, y: 0, data: { files: ['uploads/nope.png'] } }] } }) });
    assert.equal(r.status, 400);
  } finally {
    server.close();
    await queue.close();
  }
});

test('HTTP: Chrome extension bridge for Flow / Meta web jobs', async () => {
  const { providers, settings, queue, chars } = await setup();
  const app = createApp({ providers, settings, queue, characters: chars });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  const h = { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey };
  settings.providers['flow-web'].startGapMs = 0;
  try {
    assert.equal(settings.providers['meta-web'].concurrency, 1);
    let r = await fetch(`${base}/bridge/poll?site=flow`);
    assert.equal(r.status, 401, 'needs the API key');
    r = await fetch(`${base}/batches`, { method: 'POST', headers: h, body: JSON.stringify({ prompts: 'mèo cam\nchó trắng', image: { provider: 'flow-web', model: 'flow-image' } }) });
    assert.equal(r.status, 201, await r.clone().text());
    const { batchId } = (await r.json()) as { batchId: string };
    // the queue starts the job; it waits for the extension
    type T = { id: string; prompt: string; kind: string };
    let task = null as T | null;
    for (let i = 0; i < 50 && !task; i++) {
      await new Promise((res) => setTimeout(res, 100));
      task = ((await (await fetch(`${base}/bridge/poll?site=flow&version=test`, { headers: h })).json()) as { task: T | null }).task;
    }
    if (!task) throw new Error('extension gets a task');
    assert.equal(task.kind, 'image');
    assert.equal((await (await fetch(`${base}/bridge/poll?site=meta`, { headers: h })).json()).task, null, 'other site gets nothing');
    type S = Record<string, { connected: boolean; working: number; state: string; message: string }>;
    let st = (await (await fetch(`${base}/bridge/status`, { headers: h })).json()) as S;
    assert.equal(st.flow.connected, true);
    assert.equal(st.flow.working, 1);
    r = await fetch(`${base}/bridge/tasks/${task.id}/heartbeat`, { method: 'POST', headers: h, body: JSON.stringify({ state: 'blocked', message: 'Trang hiện CAPTCHA', progress: 0.3 }) });
    assert.deepEqual(await r.json(), { alive: true });
    st = (await (await fetch(`${base}/bridge/status`, { headers: h })).json()) as S;
    assert.equal(st.flow.state, 'blocked');
    // send back two images
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const fd = new FormData();
    fd.append('files', new Blob([png], { type: 'image/png' }), 'a.png');
    fd.append('files', new Blob([png], { type: 'image/png' }), 'b.png');
    r = await fetch(`${base}/bridge/tasks/${task.id}/result`, { method: 'POST', headers: { 'X-API-Key': settings.apiKey }, body: fd });
    assert.equal(r.status, 200, await r.clone().text());
    // second job: the extension reports a policy refusal
    let t2: { id: string; prompt: string } | null = null;
    for (let i = 0; i < 50 && !t2; i++) {
      await new Promise((res) => setTimeout(res, 100));
      t2 = ((await (await fetch(`${base}/bridge/poll?site=flow`, { headers: h })).json()) as { task: typeof t2 }).task;
    }
    assert.notEqual(t2!.prompt, task.prompt);
    await fetch(`${base}/bridge/tasks/${t2!.id}/fail`, { method: 'POST', headers: h, body: JSON.stringify({ kind: 'policy', message: 'Trang từ chối prompt' }) });
    await waitBatch(queue, batchId, 10_000);
    const jobs = queue.list({ batchId }).sort((a, b) => a.index - b.index);
    assert.equal(jobs[0].status, 'done');
    assert.equal(jobs[0].outputs.length, 2);
    assert.ok(jobs[0].log.some((l) => /CAPTCHA/.test(l)));
    assert.equal(jobs[1].status, 'failed');
    assert.match(jobs[1].error!, /từ chối/);
    r = await fetch(`${base}/bridge/tasks/${t2!.id}/heartbeat`, { method: 'POST', headers: h, body: '{}' });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { alive: false }, 'finished task is gone');
  } finally {
    server.close();
    await queue.close();
  }
});

test('Bridge: several accounts of one site work side by side', async () => {
  const { Bridge } = await import('./bridge.ts');
  const b = new Bridge();
  const ctx = () => ({ signal: new AbortController().signal, log: () => {}, progress: () => {} }) as never;
  const req = (prompt: string) => ({ kind: 'image', model: 'meta-image', prompt, params: {}, refs: [] }) as never;
  assert.equal(b.capacity('meta'), 0);
  const p1 = b.run('meta', req('một'), ctx());
  const p2 = b.run('meta', req('hai'), ctx());
  const t1 = b.poll('meta', { id: 'app-a', label: 'Muse 1' });
  const t2 = b.poll('meta', { id: 'app-b', label: 'Muse 2' });
  assert.ok(t1 && t2 && t1.id !== t2.id, 'each account gets its own job');
  assert.equal(b.capacity('meta'), 2);
  assert.equal(b.poll('meta', { id: 'app-c' }), null, 'nothing left');
  b.heartbeat(t1.id, { state: 'blocked', message: 'CAPTCHA' });
  let st = b.status().meta;
  assert.equal(st.clients.find((c) => c.label === 'Muse 1')?.state, 'blocked');
  assert.equal(st.clients.find((c) => c.label === 'Muse 2')?.working, true);
  // a blocked window does not take new work
  assert.equal(b.poll('meta', { id: 'app-a', state: 'blocked' }), null);
  // a window that reloads mid-job gives its job back and takes up the next waiting one (here: the same)
  assert.equal(b.poll('meta', { id: 'app-b' })?.id, t2.id);
  assert.equal(b.poll('meta', { id: 'app-c', label: 'Muse 3' }), null);
  b.complete(t1.id, [{ data: Buffer.from('x'), mimeType: 'image/png' }]);
  b.complete(t2.id, [{ data: Buffer.from('y'), mimeType: 'image/png' }]);
  assert.equal((await p1).length, 1);
  assert.equal((await p2).length, 1);
  st = b.status().meta;
  assert.equal(st.working + st.waiting, 0);
});

test('Bridge: an account that cannot make video hands the job to another one', async () => {
  const { Bridge } = await import('./bridge.ts');
  const b = new Bridge();
  const ctx = () => ({ signal: new AbortController().signal, log: () => {}, progress: () => {} }) as never;
  const req = (kind: string) => ({ kind, model: 'm', prompt: 'x', params: {}, refs: [] }) as never;
  const refusal = 'Muse không làm được yêu cầu này với tài khoản/khu vực này: "..."';
  b.poll('muse', { id: 'good' });
  b.poll('muse', { id: 'region' });

  const video = b.run('muse', req('video'), ctx());
  const t = b.poll('muse', { id: 'region' });
  assert.ok(t);
  b.fail(t.id, 'invalid', refusal);
  assert.equal(b.poll('muse', { id: 'region' }), null, 'not offered to the same account again');
  assert.equal(b.poll('muse', { id: 'good' })?.id, t.id, 'the other account takes it');
  b.complete(t.id, [{ data: Buffer.from('v'), mimeType: 'video/mp4' }]);
  assert.equal((await video).length, 1);

  // later video jobs skip it at once, images still go to it
  const next = b.run('muse', req('video'), ctx());
  const image = b.run('muse', req('image'), ctx());
  const ti = b.poll('muse', { id: 'region' });
  assert.equal(ti?.kind, 'image');
  b.complete(ti!.id, [{ data: Buffer.from('i'), mimeType: 'image/png' }]);
  await image;

  // when every account refuses, the job fails with the reason
  const tn = b.poll('muse', { id: 'good' });
  assert.equal(tn?.kind, 'video');
  const failed = assert.rejects(next, /khu vực này/);
  b.fail(tn!.id, 'invalid', refusal);
  await failed;

  // and a new one does not wait forever
  const stuck = assert.rejects(b.run('muse', req('video'), ctx()), /khu vực này/);
  assert.equal(b.poll('muse', { id: 'region' }), null);
  await stuck;
});

test('Bridge: a region refusal follows the Chrome profile to new tabs and survives a restart', async () => {
  const { Bridge } = await import('./bridge.ts');
  const ctx = () => ({ signal: new AbortController().signal, log: () => {}, progress: () => {} }) as never;
  const video = { kind: 'video', model: 'm', prompt: 'x', params: {}, refs: [] } as never;
  const refusal = 'Muse không làm được yêu cầu này với tài khoản/khu vực này: "..."';
  const b = new Bridge();
  let changed = 0;
  b.onUnsupportedChange = () => changed++;
  b.poll('muse', { id: 'tab1', account: 'prof4' });
  b.poll('muse', { id: 'tab2', account: 'prof1' });
  const p = b.run('muse', video, ctx());
  const t = b.poll('muse', { id: 'tab1', account: 'prof4' })!;
  const before = changed;
  b.fail(t.id, 'invalid', refusal);
  assert.equal(changed, before + 1, 'the refusal is saved');
  assert.equal(b.poll('muse', { id: 'tab3', account: 'prof4' }), null, 'a new tab of the same profile is skipped too');
  assert.equal(b.poll('muse', { id: 'tab2', account: 'prof1' })?.id, t.id);
  b.complete(t.id, [{ data: Buffer.from('v'), mimeType: 'video/mp4' }]);
  await p;

  const saved = JSON.parse(JSON.stringify(b.dumpUnsupported()));
  const b2 = new Bridge();
  b2.loadUnsupported(saved);
  b2.poll('muse', { id: 'tabX', account: 'prof1' });
  const p2 = b2.run('muse', video, ctx());
  assert.equal(b2.poll('muse', { id: 'tabY', account: 'prof4' }), null, 'remembered after restart');
  const t2 = b2.poll('muse', { id: 'tabX', account: 'prof1' })!;
  b2.complete(t2.id, [{ data: Buffer.from('v'), mimeType: 'video/mp4' }]);
  await p2;
});

test('Bridge: per-account pace (pause between jobs, jobs per 24 hours)', async () => {
  const { Bridge } = await import('./bridge.ts');
  const ctx = () => ({ signal: new AbortController().signal, log: () => {}, progress: () => {} }) as never;
  const img = { kind: 'image', model: 'm', prompt: 'x', params: {}, refs: [] } as never;
  const done = (b: InstanceType<typeof Bridge>, id: string) => b.complete(id, [{ data: Buffer.from('i'), mimeType: 'image/png' }]);
  const b = new Bridge();
  b.pace = () => ({ gapMs: 60_000, perDay: 0 });
  const p1 = b.run('muse', img, ctx());
  const p2 = b.run('muse', img, ctx());
  const t1 = b.poll('muse', { id: 'a', account: 'A' })!;
  done(b, t1.id);
  await p1;
  assert.equal(b.poll('muse', { id: 'a2', account: 'A' }), null, 'same account rests, even from a new tab');
  assert.match(b.status().muse.clients.find((c) => c.id === 'muse:a2')!.message ?? '', /Nghỉ giữa các job/);
  const t2 = b.poll('muse', { id: 'b', account: 'B' })!;
  assert.ok(t2, 'another account takes it');
  done(b, t2.id);
  await p2;

  // daily cap, kept across a restart
  const c = new Bridge();
  c.pace = () => ({ gapMs: 0, perDay: 2 });
  for (let i = 0; i < 2; i++) {
    const p = c.run('muse', img, ctx());
    done(c, c.poll('muse', { id: 'a', account: 'A' })!.id);
    await p;
  }
  const d = new Bridge();
  d.pace = () => ({ gapMs: 0, perDay: 2 });
  d.loadUsage(JSON.parse(JSON.stringify(c.dumpUsage())));
  const p3 = d.run('muse', img, ctx());
  assert.equal(d.poll('muse', { id: 'a', account: 'A' }), null);
  assert.match(d.status().muse.clients[0].message ?? '', /Đã đủ 2 job/);
  done(d, d.poll('muse', { id: 'b', account: 'B' })!.id);
  await p3;
});
