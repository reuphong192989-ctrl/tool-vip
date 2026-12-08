import path from 'node:path';
import fs from 'node:fs/promises';
import { pcmRate, pcmToWav } from '../audio.ts';
import { GoogleGenAI, VideoGenerationReferenceType, type GenerateVideosOperation } from '@google/genai';
import { ProviderError, type GenContext, type GenOutput, type GenRequest, type ProviderAdapter, type RefImage } from '../types.ts';
import { classifyError, sleep } from './errors.ts';

/**
 * Official Gemini API (Google AI Studio key). Covers Nano Banana (Gemini image models),
 * Imagen 4 and Veo 3.x. New model ids can be added from Settings without code changes:
 * ids starting with "imagen" use generateImages, "veo" use generateVideos, others generateContent.
 */
// Prebuilt voices of the Gemini TTS models (they read Vietnamese and ~24 other languages, detected from the text).
const GEMINI_VOICES = [
  'Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina',
  'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix',
  'Sadachbia', 'Sadaltager', 'Sulafat',
];

const IMG_ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '4:5', '5:4'];

// The SDK's default API version (v1) lacks fields the app needs (speechConfig for TTS gives "Unknown name"), so pin v1beta.
const client = (apiKey: string) => new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });

export const geminiProvider: ProviderAdapter = {
  id: 'gemini',
  label: 'Google Gemini API (Nano Banana · Omni video · TTS)',
  needsCredential: true,
  models: [
    { id: 'gemini-3-pro-image-preview', label: 'Nano Banana Pro', kind: 'image', aspectRatios: IMG_ASPECTS, maxRefs: 14, imageSizes: ['1K', '2K', '4K'] },
    { id: 'gemini-2.5-flash-image', label: 'Nano Banana', kind: 'image', aspectRatios: IMG_ASPECTS, maxRefs: 3 },
    { id: 'gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image', kind: 'image', aspectRatios: IMG_ASPECTS, maxRefs: 3 },
    // Video for AI Studio keys (12/2026): Gemini Omni through the Interactions API; about 40 s for a 10 s 1280x720 clip with sound.
    { id: 'gemini-omni-1.2-flash', label: 'Gemini Omni 1.2 Flash · video', kind: 'video', supportsFirstFrame: true, maxRefs: 0 },
    { id: 'gemini-omni-flash-preview', label: 'Gemini Omni Flash Preview · video', kind: 'video', supportsFirstFrame: true, maxRefs: 0 },
    // Veo and Imagen ids answer 404 "Model is not found" for AI Studio keys (checked 08/12/2026), and the SDK refuses
    // generateVideos/generateImages there; they stay usable from Settings (extra models) for keys that still have them.
    // Google retires text models for new keys (gemini-2.5-flash answered 404 in 12/2026); the -latest aliases follow the current one.
    { id: 'gemini-flash-latest', label: 'Gemini Flash (mới nhất)', kind: 'text', maxRefs: 10 },
    { id: 'gemini-flash-lite-latest', label: 'Gemini Flash Lite (mới nhất)', kind: 'text', maxRefs: 10 },
    { id: 'gemini-pro-latest', label: 'Gemini Pro (mới nhất)', kind: 'text', maxRefs: 10 },
    { id: 'gemini-3.8-flash-tts', label: 'Gemini 3.8 Flash TTS', kind: 'audio', voices: GEMINI_VOICES, supportsStyle: true, maxChars: 4000 },
    { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash Lite TTS', kind: 'audio', voices: GEMINI_VOICES, supportsStyle: true, maxChars: 4000 },
    { id: 'gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash TTS', kind: 'audio', voices: GEMINI_VOICES, supportsStyle: true, maxChars: 4000 },
    { id: 'gemini-2.5-pro-preview-tts', label: 'Gemini 2.5 Pro TTS', kind: 'audio', voices: GEMINI_VOICES, supportsStyle: true, maxChars: 4000 },
  ],

  async generate(req, ctx) {
    const ai = client(ctx.credential);
    try {
      if (req.kind === 'audio') return await genSpeech(ai, req, ctx);
      if (req.model.startsWith('gemini-omni')) return await genOmni(ai, req, ctx);
      if (req.model.startsWith('veo')) return await genVideo(ai, req, ctx);
      if (req.model.startsWith('imagen')) return await genImagen(ai, req, ctx);
      return await genNanoBanana(ai, req, ctx);
    } catch (e) {
      throw classifyError(e, ctx.signal);
    }
  },

  async complete(req, ctx) {
    const ai = client(ctx.credential);
    try {
      const res = await ai.models.generateContent({
        model: req.model,
        contents: [
          {
            role: 'user',
            parts: [...req.images.map((r) => ({ inlineData: { data: r.data.toString('base64'), mimeType: r.mimeType } })), { text: req.prompt }],
          },
        ],
        config: {
          systemInstruction: req.system,
          temperature: req.temperature,
          ...(req.json ? { responseMimeType: 'application/json' } : {}),
          abortSignal: ctx.signal,
        },
      });
      const text = res.text ?? '';
      if (!text.trim()) throw new ProviderError(res.promptFeedback?.blockReason ? 'policy' : 'transient', `Model không trả lời${res.promptFeedback?.blockReason ? ` (${res.promptFeedback.blockReason})` : ''}`);
      return text;
    } catch (e) {
      throw classifyError(e, ctx.signal);
    }
  },
};

function veo(id: string, label: string) {
  return {
    id,
    label,
    kind: 'video' as const,
    aspectRatios: ['16:9', '9:16'],
    durations: [4, 6, 8],
    resolutions: ['720p', '1080p'],
    supportsFirstFrame: true,
    supportsLastFrame: true,
    maxRefs: 3,
  };
}

/** Text to speech: the answer is raw 16-bit PCM, wrapped here as WAV. A reading style goes in front of the text. */
async function genSpeech(ai: GoogleGenAI, req: GenRequest, ctx: GenContext): Promise<GenOutput[]> {
  const voice = GEMINI_VOICES.includes(req.params.voice ?? '') ? req.params.voice! : 'Kore';
  const text = req.params.style?.trim() ? `${req.params.style.trim()}:\n${req.prompt}` : req.prompt;
  const res = await ai.models.generateContent({
    model: req.model,
    contents: [{ role: 'user', parts: [{ text }] }],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      abortSignal: ctx.signal,
    },
  });
  const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) {
    const reason = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? 'không có âm thanh trả về';
    throw new ProviderError(/SAFETY|BLOCK|PROHIBITED/i.test(String(reason)) ? 'policy' : 'transient', `Gemini TTS: ${reason}`);
  }
  const data = Buffer.from(part.inlineData.data, 'base64');
  const mime = part.inlineData.mimeType ?? '';
  return [{ data: /wav/i.test(mime) ? data : pcmToWav(data, pcmRate(mime)), mimeType: 'audio/wav' }];
}

const asImage = (r: RefImage) => ({ imageBytes: r.data.toString('base64'), mimeType: r.mimeType });

async function genNanoBanana(ai: GoogleGenAI, req: GenRequest, ctx: GenContext): Promise<GenOutput[]> {
  const count = Math.max(1, req.params.count ?? 1);
  const parts = [
    ...req.refs.map((r) => ({ inlineData: { data: r.data.toString('base64'), mimeType: r.mimeType } })),
    { text: req.params.negativePrompt ? `${req.prompt}\n\nAvoid: ${req.params.negativePrompt}` : req.prompt },
  ];
  const one = async () => {
    const res = await ai.models.generateContent({
      model: req.model,
      contents: [{ role: 'user', parts }],
      config: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          ...(req.params.aspectRatio ? { aspectRatio: req.params.aspectRatio } : {}),
          ...(req.params.imageSize ? { imageSize: req.params.imageSize } : {}),
        },
        ...(req.params.seed !== undefined ? { seed: req.params.seed } : {}),
        abortSignal: ctx.signal,
      },
    });
    const cand = res.candidates?.[0];
    const imgs = (cand?.content?.parts ?? []).filter((p) => p.inlineData?.data);
    if (!imgs.length) {
      const reason = cand?.finishReason ?? res.promptFeedback?.blockReason ?? 'không có ảnh trả về';
      const text = (cand?.content?.parts ?? []).map((p) => p.text).filter(Boolean).join(' ').slice(0, 300);
      throw new ProviderError(/SAFETY|PROHIBITED|BLOCK|IMAGE_OTHER/i.test(String(reason)) ? 'policy' : 'transient', `${reason}${text ? `: ${text}` : ''}`);
    }
    return imgs.map((p) => ({ data: Buffer.from(p.inlineData!.data!, 'base64'), mimeType: p.inlineData!.mimeType ?? 'image/png' }));
  };
  // Gemini image models return one image per call: fan out in parallel.
  const results = await Promise.all(Array.from({ length: count }, one));
  ctx.progress(1);
  return results.flat();
}

async function genImagen(ai: GoogleGenAI, req: GenRequest, ctx: GenContext): Promise<GenOutput[]> {
  if (req.refs.length) ctx.log('Imagen không nhận ảnh tham chiếu: bỏ qua ảnh tham chiếu');
  const res = await ai.models.generateImages({
    model: req.model,
    prompt: req.prompt,
    config: {
      numberOfImages: Math.min(4, Math.max(1, req.params.count ?? 1)),
      aspectRatio: req.params.aspectRatio,
      negativePrompt: req.params.negativePrompt,
      imageSize: req.params.imageSize,
      seed: req.params.seed,
      includeRaiReason: true,
      abortSignal: ctx.signal,
    },
  });
  const imgs = (res.generatedImages ?? []).filter((g) => g.image?.imageBytes);
  if (!imgs.length) {
    const reason = res.generatedImages?.find((g) => g.raiFilteredReason)?.raiFilteredReason;
    throw new ProviderError(reason ? 'policy' : 'transient', reason ?? 'Imagen không trả về ảnh');
  }
  return imgs.map((g) => ({ data: Buffer.from(g.image!.imageBytes!, 'base64'), mimeType: g.image!.mimeType ?? 'image/png' }));
}

/**
 * Gemini Omni answers only through the Interactions API ("This model only supports Interactions API" from generateContent).
 * Run it in the background and poll; the clip comes back inline in a model_output step.
 */
async function genOmni(ai: GoogleGenAI, req: GenRequest, ctx: GenContext): Promise<GenOutput[]> {
  type Part = { type?: string; data?: string; uri?: string; mime_type?: string; text?: string };
  type Interaction = { id: string; status: string; steps?: { type?: string; content?: Part[] }[]; error?: unknown };
  const api = (ai as unknown as { interactions: { create(p: object): Promise<Interaction>; get(id: string): Promise<Interaction>; cancel(id: string): Promise<unknown> } }).interactions;
  const text = req.params.aspectRatio ? `${req.prompt}

Aspect ratio: ${req.params.aspectRatio}.` : req.prompt;
  // A first frame goes in as an image next to the text, with a line asking the clip to start from it.
  const input = req.firstFrame
    ? [
        { type: 'image', data: req.firstFrame.data.toString('base64'), mime_type: req.firstFrame.mimeType },
        { type: 'text', text: `Animate this image as the first frame of the video. ${text}` },
      ]
    : text;
  let it = await api.create({ model: req.model, input, response_modalities: ['video'], background: true });
  ctx.log(`Omni interaction ${it.id} đã gửi`);
  const started = Date.now();
  const expected = 60_000;
  const onAbort = () => void api.cancel(it.id).catch(() => {});
  ctx.signal.addEventListener('abort', onAbort, { once: true });
  try {
    while (!['completed', 'failed', 'cancelled', 'incomplete'].includes(it.status)) {
      await sleep(8000, ctx.signal);
      it = await api.get(it.id);
      ctx.progress(Math.min(0.95, (Date.now() - started) / expected));
      if (Date.now() - started > 20 * 60_000) throw new ProviderError('transient', 'Omni quá 20 phút chưa xong');
    }
  } finally {
    ctx.signal.removeEventListener('abort', onAbort);
  }
  if (it.status !== 'completed') throw classifyError({ message: `Omni ${it.status}: ${JSON.stringify(it.error ?? '').slice(0, 400)}` });
  const parts = (it.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []);
  const vids = parts.filter((p) => p.type === 'video' && p.data);
  if (!vids.length) {
    const said = parts.map((p) => p.text).filter(Boolean).join(' ').slice(0, 300);
    throw new ProviderError(said ? 'policy' : 'transient', said ? `Omni không trả video: ${said}` : 'Omni không trả về video');
  }
  ctx.progress(1);
  return vids.map((v) => ({ data: Buffer.from(v.data!, 'base64'), mimeType: v.mime_type ?? 'video/mp4' }));
}

async function genVideo(ai: GoogleGenAI, req: GenRequest, ctx: GenContext): Promise<GenOutput[]> {
  const p = req.params;
  const refs = req.firstFrame ? [] : req.refs.slice(0, 3);
  let op: GenerateVideosOperation = await ai.models.generateVideos({
    model: req.model,
    prompt: req.prompt,
    ...(req.firstFrame ? { image: asImage(req.firstFrame) } : {}),
    config: {
      numberOfVideos: 1,
      aspectRatio: p.aspectRatio,
      durationSeconds: p.durationSeconds,
      resolution: p.resolution && p.resolution !== '4k' ? p.resolution : undefined,
      negativePrompt: p.negativePrompt,
      seed: p.seed,
      ...(p.generateAudio !== undefined ? { generateAudio: p.generateAudio } : {}),
      ...(req.lastFrame ? { lastFrame: asImage(req.lastFrame) } : {}),
      ...(refs.length
        ? { referenceImages: refs.map((r) => ({ image: asImage(r), referenceType: VideoGenerationReferenceType.ASSET })) }
        : {}),
    },
  });
  ctx.log(`Veo operation ${op.name ?? ''} đã gửi`);
  const started = Date.now();
  const expected = 90_000;
  while (!op.done) {
    await sleep(8000, ctx.signal);
    op = await ai.operations.getVideosOperation({ operation: op });
    ctx.progress(Math.min(0.95, (Date.now() - started) / expected));
    if (Date.now() - started > 20 * 60_000) throw new ProviderError('transient', 'Veo quá 20 phút chưa xong');
  }
  if (op.error) {
    const msg = JSON.stringify(op.error).slice(0, 500);
    throw classifyError({ message: msg, code: (op.error as { code?: number }).code });
  }
  const resp = op.response as { generatedVideos?: { video?: { uri?: string; videoBytes?: string; mimeType?: string } }[]; raiMediaFilteredReasons?: string[] } | undefined;
  const vids = resp?.generatedVideos ?? [];
  if (!vids.length) {
    const why = resp?.raiMediaFilteredReasons?.join('; ');
    throw new ProviderError(why ? 'policy' : 'transient', why ?? 'Veo không trả về video');
  }
  const outs: GenOutput[] = [];
  for (const [i, v] of vids.entries()) {
    if (v.video?.videoBytes) {
      outs.push({ data: Buffer.from(v.video.videoBytes, 'base64'), mimeType: v.video.mimeType ?? 'video/mp4' });
      continue;
    }
    const file = path.join(ctx.tmpDir, `veo-${Date.now()}-${i}.mp4`);
    await ai.files.download({ file: v, downloadPath: file });
    await fs.access(file);
    outs.push({ filePath: file, mimeType: 'video/mp4' });
  }
  ctx.progress(1);
  return outs;
}
