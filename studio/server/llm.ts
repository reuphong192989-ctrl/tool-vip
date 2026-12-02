import type { CharacterLibrary } from './characters.ts';
import { parsePromptLine } from './prompts.ts';
import { ProviderError, type ProviderAdapter, type RefImage, type Settings, type TextRequest } from './types.ts';

/**
 * Prompt assistant: turns short ideas (plus optional reference images) into finished image or video prompts
 * with a language model. Inline tags ([8s] [9:16] [x3]…) and @character mentions in the idea are kept as is,
 * so the result can go straight into a batch.
 */

export type PromptTarget = 'image' | 'video';

interface Category {
  label: string;
  guide: string;
}

export const CATEGORIES: Record<PromptTarget, Record<string, Category>> = {
  image: {
    default: { label: 'Tự chọn', guide: 'Pick the visual style that best serves the idea.' },
    photo_portrait: { label: 'Ảnh chân dung', guide: 'Photographic portrait: lens and focal length, lighting setup, skin texture, expression, background separation.' },
    product_commercial: { label: 'Ảnh sản phẩm', guide: 'Commercial product shot: hero angle, studio or lifestyle set, materials and reflections, clean composition with room for copy.' },
    cinematic_still: { label: 'Khung hình điện ảnh', guide: 'Film still: shot size, camera angle, lens, colour grade, atmosphere, motivated light, a moment inside a story.' },
    illustration_anime: { label: 'Minh hoạ / anime', guide: 'Illustration or anime: name the art style, line quality, shading, palette and character design details.' },
    render_3d: { label: '3D render', guide: '3D render: renderer look, materials, global illumination, depth of field, stylised or photoreal.' },
    infographic_text: { label: 'Infographic / có chữ', guide: 'Layout with text: give every piece of on-image text verbatim in quotes, its position, font style and hierarchy.' },
    logo_minimal: { label: 'Logo tối giản', guide: 'Minimal logo or icon: simple geometry, flat colours, negative space, plain background, no mockup.' },
    architecture_interior: { label: 'Kiến trúc / nội thất', guide: 'Architecture or interior: viewpoint, materials, time of day, lighting, styling props, lens with straight verticals.' },
    food_drink: { label: 'Đồ ăn / đồ uống', guide: 'Food photography: plating, garnish, textures, steam or condensation, props, angle and soft directional light.' },
    fashion_editorial: { label: 'Thời trang', guide: 'Fashion editorial: outfit and fabric details, pose, styling, set, editorial lighting and magazine colour grade.' },
    character_sheet: {
      label: 'Character sheet',
      guide:
        'Character reference sheet for keeping one character consistent across many images: the same character shown front, three-quarter, side and back views, full body plus a close-up of the face, neutral pose, plain light-grey background, even lighting, consistent proportions, outfit and colours fully described, no scenery.',
    },
    nature_wildlife: { label: 'Thiên nhiên / động vật', guide: 'Nature or wildlife: habitat, behaviour, telephoto or macro lens, natural light and weather.' },
  },
  video: {
    default: { label: 'Tự chọn', guide: 'Pick the treatment that best serves the idea.' },
    cinematic_narrative: { label: 'Điện ảnh kể chuyện', guide: 'Narrative film shot: subject and action beat by beat, camera move, shot size, lens, lighting, mood, ambient sound.' },
    documentary_nature: { label: 'Phim tài liệu', guide: 'Documentary: observational camera, natural light, real-world detail, calm narration-friendly pacing, natural sound.' },
    product_commercial_video: { label: 'Quảng cáo sản phẩm', guide: 'Product commercial: hero reveal, smooth camera move around the product, polished lighting, end on a clean packshot.' },
    dialogue_scene: {
      label: 'Cảnh hội thoại',
      guide: 'Dialogue scene: who speaks, their exact line in quotes in the original language, tone of voice, reactions, framing that cuts between speakers, room tone.',
    },
    action_sequence: { label: 'Hành động', guide: 'Action: clear physical choreography, fast camera, impacts, motion blur, energetic sound design.' },
    establishing_timelapse: { label: 'Toàn cảnh / timelapse', guide: 'Establishing shot or timelapse: wide view, slow camera move, light and weather changing over time.' },
    music_video: { label: 'MV ca nhạc', guide: 'Music video: rhythmic camera and cuts, stylised lighting and colour, performance or mood imagery, describe the music.' },
    animation_style: { label: 'Hoạt hình', guide: 'Animation: name the animation style, character acting, squash and stretch where it fits, colour script.' },
    ugc_vlog: { label: 'UGC / vlog', guide: 'UGC or vlog: handheld phone camera, talking to camera, natural home or street setting, casual speech in quotes.' },
    asmr_closeup: { label: 'ASMR cận cảnh', guide: 'ASMR close-up: macro detail, slow gentle motion, describe the crisp sounds precisely.' },
    horror_suspense: { label: 'Kinh dị / hồi hộp', guide: 'Horror or suspense: low-key light, slow creeping camera, negative space, unsettling sound cues.' },
  },
};

export interface WriteRequest {
  /** One idea per line (mode each) or one idea (mode variants). */
  ideas: string | string[];
  /** each: one prompt per idea line. variants: `count` different prompts from the first idea. */
  mode?: 'each' | 'variants';
  count?: number;
  target?: PromptTarget;
  category?: string;
  /** en: write the prompt in English (spoken lines and on-image text stay in their language). same: same language as the idea. */
  lang?: 'en' | 'same';
  /** Reference images the model looks at (virtual paths). */
  refs?: string[];
  provider?: string;
  model?: string;
}

export interface WriteResult {
  prompts: string[];
  warnings: string[];
  provider: string;
  model: string;
}

export interface WriteDeps {
  providers: Map<string, ProviderAdapter>;
  settings: Settings;
  characters: CharacterLibrary;
  loadImage: (rel: string) => Promise<RefImage>;
  /** Runs fn with a credential of the provider (KeyPool aware). */
  withCredential: <T>(provider: string, fn: (credential: string) => Promise<T>, signal?: AbortSignal) => Promise<T>;
  signal?: AbortSignal;
}

const MAX_IDEAS = 200;
const MAX_VARIANTS = 20;
const PARALLEL = 3;

export function systemPrompt(target: PromptTarget, category: string, lang: 'en' | 'same', count: number) {
  const cat = CATEGORIES[target][category] ?? CATEGORIES[target].default;
  const kind = target === 'image' ? 'an AI image generator (Nano Banana, Imagen, GPT Image)' : 'an AI video generator (Veo, an 8-second shot with native audio)';
  return [
    `You write prompts for ${kind}.`,
    `Category: ${category in CATEGORIES[target] ? category : 'default'}`,
    `Style guide: ${cat.guide}`,
    '',
    'Rules:',
    '- Each prompt is one paragraph of 40-120 words, concrete and visual, present tense, no lists, no headings, no line breaks.',
    target === 'video'
      ? '- Describe one continuous shot: subject, action over time, camera movement, framing, lighting, mood, and sound (dialogue in quotes, sound effects, ambience, music). Do not ask for on-screen captions.'
      : '- Describe subject, composition, setting, lighting, colour palette, style and quality cues.',
    '- Tokens written like @Name refer to a saved character. Keep every @Name token exactly as written, in the place where that character appears. Never replace it with a description of the character.',
    '- If reference images are attached, they show the subject, character or style to keep. Describe how they are used; do not invent a different look.',
    lang === 'en'
      ? '- Write the prompt in English. Spoken dialogue, song lyrics and any text that must appear in the image stay in their original language, in quotes.'
      : '- Write the prompt in the same language as the idea.',
    '- Stay faithful to the idea. Do not add text overlays, logos, watermarks or real brand names unless the idea asks for them.',
    count > 1 ? `- Write ${count} clearly different prompts: vary composition, camera, lighting and moment while keeping the same idea.` : '- Write one prompt.',
    '',
    'Answer with JSON only: {"prompts": ["..."]}',
  ].join('\n');
}

/** Split an idea into the part the model rewrites and the inline tags we put back afterwards. */
export function splitTags(idea: string) {
  const tags: string[] = [];
  const text = idea.replace(/\[[^\]]+\]/g, (whole) => {
    if (parsePromptLine(whole).prompt === '') {
      tags.push(whole);
      return ' ';
    }
    return whole;
  });
  return { text: text.replace(/\s+/g, ' ').trim(), tags };
}

/** Pulls the prompt list out of a model answer (JSON, fenced JSON, or plain lines as a fallback). */
export function parsePrompts(answer: string): string[] {
  const clean = answer.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const one = (s: unknown) =>
    String(s ?? '')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/^["'“]+|["'”]+$/g, '')
      .trim();
  try {
    const j = JSON.parse(clean.slice(clean.indexOf('{') >= 0 && !clean.startsWith('[') ? clean.indexOf('{') : 0));
    const list = Array.isArray(j) ? j : Array.isArray(j?.prompts) ? j.prompts : typeof j?.prompt === 'string' ? [j.prompt] : null;
    if (list) return list.map(one).filter(Boolean);
  } catch {
    /* not JSON */
  }
  return clean
    .split(/\n+/)
    .map((l) => one(l.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '')))
    .filter(Boolean);
}

export function pickLlm(deps: Pick<WriteDeps, 'providers' | 'settings'>, provider?: string, model?: string) {
  const textModels = (id: string) => {
    const p = deps.providers.get(id);
    if (!p?.complete) return [];
    const extra = deps.settings.providers[id]?.extraModels.filter((m) => m.kind === 'text').map((m) => m.id) ?? [];
    return [...p.models.filter((m) => m.kind === 'text').map((m) => m.id), ...extra];
  };
  const usable = (id: string) => {
    const ps = deps.settings.providers[id];
    const p = deps.providers.get(id);
    return !!p?.complete && !!ps?.enabled && (!p.needsCredential || ps.credentials.length > 0);
  };
  let pid = provider ?? deps.settings.llm?.provider;
  if (!pid || !deps.providers.get(pid)?.complete) {
    // First provider that can write text and has a key. The offline mock only when chosen explicitly.
    pid = [...deps.providers.keys()].find((id) => id !== 'mock' && usable(id) && textModels(id).length);
  }
  if (!pid) throw new ProviderError('invalid', 'Chưa có nhà cung cấp LLM nào dùng được: thêm API key Gemini hoặc OpenAI trong Cài đặt');
  const models = textModels(pid);
  const mid = model ?? (deps.settings.llm?.provider === pid ? deps.settings.llm.model : undefined) ?? models[0];
  if (!mid) throw new ProviderError('invalid', `${pid} không có model viết văn bản`);
  return { provider: pid, model: mid };
}

export async function writePrompts(req: WriteRequest, deps: WriteDeps): Promise<WriteResult> {
  const target: PromptTarget = req.target === 'video' ? 'video' : 'image';
  const category = req.category && req.category in CATEGORIES[target] ? req.category : 'default';
  const lang = req.lang === 'same' ? 'same' : 'en';
  const mode = req.mode === 'variants' ? 'variants' : 'each';
  const rawIdeas = (Array.isArray(req.ideas) ? req.ideas : String(req.ideas ?? '').split(/\r?\n/)).map((s) => String(s).trim()).filter((s) => s && !s.startsWith('#'));
  if (!rawIdeas.length) throw new ProviderError('invalid', 'Chưa có ý tưởng nào');
  if (rawIdeas.length > MAX_IDEAS) throw new ProviderError('invalid', `Tối đa ${MAX_IDEAS} ý tưởng mỗi lần`);
  const ideas = mode === 'variants' ? [rawIdeas.join(' ')] : rawIdeas;
  const count = mode === 'variants' ? Math.max(1, Math.min(MAX_VARIANTS, Math.round(req.count ?? 4))) : 1;

  const { provider, model } = pickLlm(deps, req.provider, req.model);
  const adapter = deps.providers.get(provider)!;
  const maxImages = adapter.models.find((m) => m.id === model)?.maxRefs ?? 10;
  const warnings: string[] = [];
  const refPaths = [...new Set(req.refs ?? [])];
  if (refPaths.length > maxImages) warnings.push(`Model ${model} xem tối đa ${maxImages} ảnh: dùng ${maxImages} ảnh đầu`);
  const images = await Promise.all(refPaths.slice(0, maxImages).map(deps.loadImage));
  const system = systemPrompt(target, category, lang, count);

  const one = async (idea: string, row: number): Promise<string[]> => {
    const { text, tags } = splitTags(idea);
    const mentions = parsePromptLine(text).mentions;
    const known = mentions.map((m) => deps.characters.findByName(m)).filter((c): c is NonNullable<typeof c> => !!c);
    const unknown = mentions.filter((m) => !deps.characters.findByName(m));
    if (unknown.length) warnings.push(`Dòng ${row + 1}: chưa có nhân vật ${unknown.map((u) => '@' + u).join(', ')}`);
    const cast = known.map((c) => `@${c.name}: ${[c.notes, target === 'video' && c.voice ? `voice: ${c.voice}` : ''].filter(Boolean).join('; ') || '(no notes)'}`);
    const prompt = [`IDEA: ${text}`, ...(cast.length ? ['CHARACTERS (keep the @Name tokens):', ...cast] : []), `COUNT: ${count}`].join('\n');
    const textReq: TextRequest = { model, system, prompt, images, temperature: count > 1 ? 0.9 : 0.7, json: true };
    const answer = await deps.withCredential(provider, (credential) => adapter.complete!(textReq, { credential, signal: deps.signal ?? new AbortController().signal }), deps.signal);
    let out = parsePrompts(answer).slice(0, count);
    if (!out.length) throw new ProviderError('transient', `Dòng ${row + 1}: model trả lời không đúng định dạng`);
    // Put back any @mention the model dropped, so the batch still attaches the character.
    out = out.map((p) => {
      const missing = mentions.filter((m) => !new RegExp(`(^|[\\s(,])@${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'iu').test(p));
      return [missing.length ? `${missing.map((m) => '@' + m).join(' ')} ${p}` : p, ...tags].join(' ').trim();
    });
    return out;
  };

  const results: string[][] = new Array(ideas.length);
  const errors: string[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, ideas.length) }, async () => {
      while (next < ideas.length) {
        const i = next++;
        try {
          results[i] = await one(ideas[i], i);
        } catch (e) {
          const err = e as ProviderError;
          // Stop everything on a problem that will hit every line (no key, bad model, all keys cooling down).
          if (err.kind === 'auth' || err.kind === 'invalid' || err.kind === 'rate_limit' || err.kind === 'canceled') throw err;
          errors.push(`Dòng ${i + 1}: ${err.message}`);
          results[i] = [];
        }
      }
    }),
  );
  const prompts = results.flat();
  if (!prompts.length) throw new ProviderError('transient', errors[0] ?? 'Không viết được prompt nào');
  return { prompts, warnings: [...new Set([...warnings, ...errors])], provider, model };
}
