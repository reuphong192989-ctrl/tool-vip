import { useEffect, useState } from 'react';
import { api, type UploadedFile, type WriteResult } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, Seg } from '../components.tsx';

const KEY = 'vip-studio.assistant';

interface Saved {
  category?: Record<'image' | 'video', string>;
  mode?: 'each' | 'variants';
  count?: number;
  lang?: 'en' | 'same';
}

/**
 * Prompt assistant panel: short ideas (+ optional reference images) → finished prompts from the LLM chosen
 * in Settings. Inline tags and @characters in the ideas survive, so results go straight into the batch.
 */
export function PromptAssistant({ target, currentPrompts, onUse }: { target: 'image' | 'video'; currentPrompts: string; onUse: (lines: string[], replace: boolean) => void }) {
  const { meta, toast } = useApp();
  const saved: Saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}');
    } catch {
      return {};
    }
  })();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'image' | 'video'>(target);
  const [ideas, setIdeas] = useState('');
  const [category, setCategory] = useState<Record<'image' | 'video', string>>(saved.category ?? { image: 'default', video: 'default' });
  const [mode, setMode] = useState<'each' | 'variants'>(saved.mode ?? 'each');
  const [count, setCount] = useState(saved.count ?? 4);
  const [lang, setLang] = useState<'en' | 'same'>(saved.lang ?? 'en');
  const [images, setImages] = useState<UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WriteResult | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => setKind(target), [target]);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ category, mode, count, lang }));
    } catch {
      /* ignore */
    }
  }, [category, mode, count, lang]);

  const llm = meta?.llm.current;
  const llmLabel = llm ? (meta!.providers.find((p) => p.id === llm.provider)?.models.find((m) => m.id === llm.model)?.label ?? llm.model) : null;
  const ideaCount = ideas.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;

  const write = async () => {
    setBusy(true);
    try {
      const r = await api.post<WriteResult>('/api/prompts/write', {
        ideas,
        mode,
        count,
        target: kind,
        category: category[kind],
        lang,
        refs: images.map((f) => f.path),
      });
      setResult(r);
      setDraft(r.prompts.join('\n'));
      if (r.warnings.length) toast(r.warnings.join(' · '), true);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const use = (replace: boolean) => {
    const lines = draft.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    onUse(lines, replace);
    toast(`${replace ? 'Đã thay' : 'Đã thêm'} ${lines.length} prompt`);
  };

  if (!open) {
    return (
      <div className="panel row" style={{ justifyContent: 'space-between' }}>
        <div>
          <strong>Trợ lý viết prompt</strong>
          <div className="hint">Viết ý tưởng ngắn, LLM viết thành prompt đầy đủ. Giữ nguyên thẻ [8s] [9:16] và @nhân vật.</div>
        </div>
        <button className="btn sm" onClick={() => setOpen(true)}>
          Mở
        </button>
      </div>
    );
  }

  return (
    <div className="panel stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Trợ lý viết prompt</h2>
        <div className="row">
          <span className="chip" title="Đổi trong Cài đặt › Trợ lý viết prompt">
            {llm ? `${llm.provider} · ${llmLabel}` : 'Chưa có LLM: thêm key Gemini hoặc OpenAI trong Cài đặt'}
          </span>
          <button className="btn sm" onClick={() => setOpen(false)}>
            Thu gọn
          </button>
        </div>
      </div>
      <div className="row">
        <Seg
          value={kind}
          onChange={setKind}
          options={[
            ['image', 'Prompt ảnh'],
            ['video', 'Prompt video'],
          ]}
        />
        <select value={category[kind]} onChange={(e) => setCategory({ ...category, [kind]: e.target.value })} style={{ width: 200 }}>
          {(meta?.llm.categories[kind] ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select value={lang} onChange={(e) => setLang(e.target.value as 'en' | 'same')} style={{ width: 190 }} title="Lời thoại và chữ trong ảnh luôn giữ ngôn ngữ gốc">
          <option value="en">Viết bằng tiếng Anh</option>
          <option value="same">Giữ ngôn ngữ của ý tưởng</option>
        </select>
      </div>
      <div className="row">
        <Seg
          value={mode}
          onChange={setMode}
          options={[
            ['each', 'Mỗi dòng một prompt'],
            ['variants', 'Nhiều biến thể từ một ý'],
          ]}
        />
        {mode === 'variants' && (
          <label className="row" style={{ gap: 6 }}>
            Số biến thể
            <input type="number" min={1} max={20} value={count} onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} style={{ width: 70 }} />
          </label>
        )}
      </div>
      <textarea
        rows={4}
        value={ideas}
        onChange={(e) => setIdeas(e.target.value)}
        placeholder={
          kind === 'video'
            ? '@Luna mở cửa tàu, gió cát thổi vào [8s]\nhai người cãi nhau trong bếp, người vợ nói "Anh lại quên rồi à?"'
            : 'chai nước hoa trên đá ướt, phong cách quảng cáo [4:5]\n@Luna mặc áo dài đứng trên cầu Hội An'
        }
      />
      <FileDrop label="Ảnh cho LLM xem (sản phẩm, nhân vật, phong cách) — tuỳ chọn" files={images} onChange={setImages} />
      <div className="row">
        <button className="btn primary" disabled={busy || !ideaCount || !llm} onClick={write}>
          {busy ? 'Đang viết…' : mode === 'variants' ? `Viết ${count} biến thể` : `Viết ${ideaCount || ''} prompt`}
        </button>
        <button className="btn sm" disabled={!currentPrompts.trim()} onClick={() => setIdeas(currentPrompts)} title="Dùng các dòng trong ô Prompt làm ý tưởng để viết lại">
          Lấy từ ô Prompt
        </button>
      </div>
      {result && (
        <div className="stack">
          <div className="hint">
            {result.prompts.length} prompt · {result.provider} · {result.model}. Sửa trực tiếp nếu cần, rồi đưa vào ô Prompt.
          </div>
          <textarea rows={Math.min(12, Math.max(4, result.prompts.length * 2))} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="row">
            <button className="btn primary" onClick={() => use(false)}>
              Thêm vào cuối ô Prompt
            </button>
            <button className="btn" onClick={() => use(true)}>
              Thay toàn bộ ô Prompt
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
