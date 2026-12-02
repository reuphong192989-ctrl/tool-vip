import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { ProviderError, type ProviderAdapter } from '../types.ts';
import { sleep } from './errors.ts';
import { toneWav } from '../audio.ts';
import { run } from './local.ts';

/**
 * Offline test provider: no key, no cost. Lets you try the queue, chains and webhook end to end.
 * Prompt markers for testing error handling: "!policy" blocked, "!flaky" fails on the first try, "!ratelimit" 429 on the first try.
 */
const calls = new Map<string, number>();

export const mockProvider: ProviderAdapter = {
  id: 'mock',
  label: 'Thử nghiệm (offline, không tốn phí)',
  needsCredential: false,
  models: [
    { id: 'mock-image', label: 'Mock ảnh', kind: 'image', aspectRatios: ['1:1', '16:9', '9:16'], maxRefs: 14 },
    { id: 'mock-video', label: 'Mock video (cần ffmpeg)', kind: 'video', aspectRatios: ['16:9', '9:16'], durations: [2, 4], supportsFirstFrame: true, supportsLastFrame: true, maxRefs: 3 },
    { id: 'mock-llm', label: 'Mock LLM', kind: 'text', maxRefs: 10 },
    { id: 'mock-tts', label: 'Mock giọng đọc', kind: 'audio', voices: ['Trầm', 'Cao'], speeds: true, supportsStyle: true, maxChars: 2000 },
  ],
  /** Echoes the idea back as prompts: "<idea> (<category>, variant i, N images)". Reads the IDEA/COUNT lines llm.ts writes. */
  async complete(req, ctx) {
    await sleep(5, ctx.signal);
    if (req.system.includes('storyboard writer')) return mockStoryboard(req.prompt, req.system);
    const idea = req.prompt.match(/^IDEA:\s*([\s\S]*?)\n(?:[A-Z]+:|$)/m)?.[1]?.trim() ?? '';
    const count = Number(req.prompt.match(/^COUNT:\s*(\d+)/m)?.[1] ?? 1);
    const category = req.system.match(/^Category: (.+)$/m)?.[1] ?? 'default';
    if (idea.includes('!policy')) throw new ProviderError('policy', 'Mock: ý tưởng bị chặn bởi chính sách');
    const prompts = Array.from({ length: count }, (_, i) => `${idea.replace(/\s+/g, ' ')} (${category}, variant ${i + 1}, ${req.images.length} images)`);
    return req.json ? JSON.stringify({ prompts }) : prompts.join('\n');
  },
  async generate(req, ctx) {
    const n = (calls.get(req.prompt) ?? 0) + 1;
    calls.set(req.prompt, n);
    await sleep(Number(req.params.extra?.delayMs ?? 400), ctx.signal);
    if (req.prompt.includes('!policy')) throw new ProviderError('policy', 'Mock: prompt bị chặn bởi chính sách');
    if (req.prompt.includes('!flaky') && n === 1) throw new ProviderError('transient', 'Mock: lỗi mạng tạm thời');
    if (req.prompt.includes('!ratelimit') && n === 1) throw new ProviderError('rate_limit', 'Mock: 429', 50);
    const hash = crypto.createHash('sha1').update(req.prompt).digest();
    if (req.kind === 'audio') {
      // ~2.5 words per second at speed 1, as a tone (higher for the "Cao" voice).
      const words = req.prompt.trim().split(/\s+/).length;
      return [{ data: toneWav(Math.max(0.5, words / 2.5 / (req.params.speed || 1)), req.params.voice === 'Cao' ? 660 : 220), mimeType: 'audio/wav' }];
    }
    if (req.kind === 'video') {
      const [w, h] = req.params.aspectRatio === '9:16' ? [360, 640] : [640, 360];
      const out = path.join(ctx.tmpDir, `mock-${Date.now()}-${hash.toString('hex').slice(0, 6)}.mp4`);
      const dur = req.params.durationSeconds ?? 2;
      const color = `0x${hash.toString('hex').slice(0, 6)}`;
      await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${w}x${h}:d=${dur}:r=30`, '-f', 'lavfi', '-i', `sine=frequency=${300 + hash[3]}:duration=${dur}`, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out], ctx.signal);
      return [{ filePath: out, mimeType: 'video/mp4' }];
    }
    const count = Math.max(1, req.params.count ?? 1);
    return Array.from({ length: count }, (_, i) => ({ data: solidPng(64, 64, [hash[0] ^ (i * 40), hash[1], hash[2]]), mimeType: 'image/png' }));
  },
};

function solidPng(w: number, h: number, [r, g, b]: number[]) {
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set([r & 255, g & 255, b & 255], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Storyboard for tests: one scene per topic shot, script sentence, or numbered subtitle line. */
function mockStoryboard(prompt: string, system: string) {
  let texts: string[];
  const topic = prompt.match(/^TOPIC: (.+)$/m)?.[1];
  if (topic) {
    const n = Number(system.match(/as (\d+) consecutive shots/)?.[1] ?? 3);
    texts = Array.from({ length: n }, (_, i) => `${topic} ${i + 1}`);
  } else if (prompt.startsWith('SCRIPT:')) {
    texts = prompt
      .slice(7)
      .split(/\n(?:CHARACTERS|$)/)[0]
      .split(/(?<=[.!?])\s+|\n+/)
      .map((t) => t.trim())
      .filter(Boolean);
  } else {
    texts = [...prompt.matchAll(/^\d+\. (.+)$/gm)].map((m) => m[1]);
  }
  if (prompt.includes('!policy')) throw new ProviderError('policy', 'Mock: bị chặn');
  return JSON.stringify({
    title: 'Mock story',
    scenes: texts.map((t, i) => ({ text: t, image: `image of ${t}`, video: `camera moves, scene ${i + 1}: ${t}` })),
  });
}
