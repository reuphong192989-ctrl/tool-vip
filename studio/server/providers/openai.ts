import { ProviderError, type GenContext, type GenOutput, type GenRequest, type ProviderAdapter, type TextContext, type TextRequest } from '../types.ts';
import { classifyError, httpJson } from './errors.ts';

/**
 * OpenAI Images API and xAI (Grok) image API: same request shape, different base URL.
 * With reference images, OpenAI uses /images/edits (multipart). Text models (prompt assistant) use Chat Completions.
 */
const OPENAI_ASPECTS = ['1:1', '3:2', '2:3', '16:9', '9:16', 'auto'];

function openaiSize(aspect?: string) {
  if (!aspect || aspect === 'auto') return 'auto';
  const [w, h] = aspect.split(':').map(Number);
  if (!w || !h) return 'auto';
  if (w === h) return '1024x1024';
  return w > h ? '1536x1024' : '1024x1536';
}

type ImagesResponse = { data?: { b64_json?: string; url?: string }[] };

async function collect(res: ImagesResponse, ctx: GenContext): Promise<GenOutput[]> {
  const outs: GenOutput[] = [];
  for (const d of res.data ?? []) {
    if (d.b64_json) outs.push({ data: Buffer.from(d.b64_json, 'base64'), mimeType: 'image/png' });
    else if (d.url) {
      const r = await fetch(d.url, { signal: ctx.signal });
      if (!r.ok) throw new ProviderError('transient', `Tải ảnh thất bại HTTP ${r.status}`);
      outs.push({ data: Buffer.from(await r.arrayBuffer()), mimeType: r.headers.get('content-type') ?? 'image/png' });
    }
  }
  if (!outs.length) throw new ProviderError('transient', 'API không trả về ảnh');
  return outs;
}

type ChatResponse = { choices?: { message?: { content?: string; refusal?: string } }[] };

/** OpenAI-compatible Chat Completions (OpenAI, xAI). Images go in as data URLs. */
async function chatComplete(baseUrl: string, req: TextRequest, ctx: TextContext): Promise<string> {
  const content = [
    ...req.images.map((r) => ({ type: 'image_url', image_url: { url: `data:${r.mimeType};base64,${r.data.toString('base64')}` } })),
    { type: 'text', text: req.prompt },
  ];
  try {
    const res = await httpJson<ChatResponse>(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ctx.credential}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: req.model,
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.images.length ? content : req.prompt },
        ],
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: ctx.signal,
    });
    const msg = res.choices?.[0]?.message;
    if (msg?.refusal) throw new ProviderError('policy', msg.refusal);
    if (!msg?.content?.trim()) throw new ProviderError('transient', 'Model không trả lời');
    return msg.content;
  } catch (e) {
    throw classifyError(e, ctx.signal);
  }
}

export const openaiProvider: ProviderAdapter = {
  id: 'openai',
  label: 'OpenAI Images API (GPT Image)',
  needsCredential: true,
  models: [
    { id: 'gpt-image-1', label: 'GPT Image 1', kind: 'image', aspectRatios: OPENAI_ASPECTS, maxRefs: 10 },
    { id: 'gpt-image-1-mini', label: 'GPT Image 1 Mini', kind: 'image', aspectRatios: OPENAI_ASPECTS, maxRefs: 10 },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini', kind: 'text', maxRefs: 10 },
    { id: 'gpt-4.1', label: 'GPT-4.1', kind: 'text', maxRefs: 10 },
  ],
  complete: (req, ctx) => chatComplete('https://api.openai.com/v1', req, ctx),
  async generate(req: GenRequest, ctx: GenContext) {
    const n = Math.min(10, Math.max(1, req.params.count ?? 1));
    const headers = { Authorization: `Bearer ${ctx.credential}` };
    try {
      if (req.refs.length) {
        const form = new FormData();
        form.set('model', req.model);
        form.set('prompt', req.prompt);
        form.set('n', String(n));
        form.set('size', openaiSize(req.params.aspectRatio));
        if (req.params.quality) form.set('quality', req.params.quality);
        for (const r of req.refs) form.append('image[]', new Blob([new Uint8Array(r.data)], { type: r.mimeType }), r.path.split('/').pop());
        return await collect(await httpJson<ImagesResponse>('https://api.openai.com/v1/images/edits', { method: 'POST', headers, body: form, signal: ctx.signal }), ctx);
      }
      const body = {
        model: req.model,
        prompt: req.prompt,
        n,
        size: openaiSize(req.params.aspectRatio),
        ...(req.params.quality ? { quality: req.params.quality } : {}),
      };
      return await collect(
        await httpJson<ImagesResponse>('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctx.signal,
        }),
        ctx,
      );
    } catch (e) {
      throw classifyError(e, ctx.signal);
    }
  },
};

export const xaiProvider: ProviderAdapter = {
  id: 'xai',
  label: 'xAI API (Grok image)',
  needsCredential: true,
  models: [
    { id: 'grok-2-image-1212', label: 'Grok 2 Image', kind: 'image', maxRefs: 0 },
    { id: 'grok-3-mini', label: 'Grok 3 mini', kind: 'text', maxRefs: 0 },
  ],
  complete: (req, ctx) => chatComplete('https://api.x.ai/v1', req, ctx),
  async generate(req: GenRequest, ctx: GenContext) {
    if (req.refs.length) ctx.log('Model này không nhận ảnh tham chiếu: bỏ qua ảnh tham chiếu');
    try {
      const body: Record<string, unknown> = {
        model: req.model,
        prompt: req.prompt,
        n: Math.min(10, Math.max(1, req.params.count ?? 1)),
        response_format: 'b64_json',
      };
      // Older grok-2-image models reject aspect_ratio; newer ones accept it.
      if (req.params.aspectRatio && !req.model.startsWith('grok-2-image')) body.aspect_ratio = req.params.aspectRatio;
      return await collect(
        await httpJson<ImagesResponse>('https://api.x.ai/v1/images/generations', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ctx.credential}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctx.signal,
        }),
        ctx,
      );
    } catch (e) {
      throw classifyError(e, ctx.signal);
    }
  },
};
