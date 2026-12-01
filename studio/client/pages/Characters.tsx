import { useEffect, useState } from 'react';
import { api, fileUrl, type Character, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop } from '../components.tsx';

const empty = { id: '', name: '', notes: '', voice: '', images: [] as UploadedFile[] };

export function CharactersPage() {
  const { toast } = useApp();
  const [list, setList] = useState<Character[]>([]);
  const [form, setForm] = useState(empty);

  const load = () => api.get<Character[]>('/api/characters').then(setList).catch((e) => toast(e.message, true));
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    try {
      await api.post('/api/characters', { id: form.id || undefined, name: form.name, notes: form.notes, voice: form.voice, images: form.images.map((i) => i.path) });
      setForm(empty);
      await load();
      toast('Đã lưu nhân vật');
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const edit = (c: Character) =>
    setForm({ id: c.id, name: c.name, notes: c.notes, voice: c.voice, images: c.images.map((p) => ({ name: p.split('/').pop()!, path: p, size: 0 })) });

  return (
    <>
      <h1>Nhân vật</h1>
      <p className="sub">Lưu một lần, dùng mãi: gõ <code>@tên</code> trong prompt, studio tự gắn ảnh tham chiếu và mô tả để nhân vật giống nhau ở mọi cảnh. Giọng nói chỉ dùng cho video có âm thanh.</p>
      <div className="grid-2">
        <div className="panel stack">
          <h2 style={{ margin: 0 }}>{form.id ? `Sửa @${form.name}` : 'Nhân vật mới'}</h2>
          <label className="field">
            Tên (không dấu cách, dùng sau @)
            <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value.replace(/\s+/g, '_') })} placeholder="Luna" />
          </label>
          <label className="field">
            Ngoại hình & tính cách
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Cô gái 20 tuổi, tóc bạc ngắn, khăn quàng đỏ, áo khoác phi công nâu…" />
          </label>
          <label className="field">
            Giọng nói (cho video)
            <input type="text" value={form.voice} onChange={(e) => setForm({ ...form, voice: e.target.value })} placeholder="Giọng nữ trầm, nói chậm, giọng miền Bắc" />
          </label>
          <FileDrop label="Ảnh tham chiếu (nên có 1–3 ảnh rõ mặt)" files={form.images} onChange={(images) => setForm({ ...form, images })} />
          <div className="row">
            <button className="btn primary" disabled={!form.name.trim()} onClick={save}>
              Lưu
            </button>
            {form.id && (
              <button className="btn" onClick={() => setForm(empty)}>
                Huỷ sửa
              </button>
            )}
          </div>
        </div>
        <div>
          {list.length === 0 ? (
            <div className="panel empty">Chưa có nhân vật nào.</div>
          ) : (
            <div className="cards">
              {list.map((c) => (
                <div className="card" key={c.id}>
                  {c.images[0] ? <img className="cover" src={fileUrl(c.images[0])} alt={c.name} /> : <div className="cover" />}
                  <div className="body">
                    <strong>@{c.name}</strong>
                    <div className="hint prompt-cell">{c.notes || 'Chưa có mô tả'}</div>
                    <div className="row">
                      <button className="btn sm" onClick={() => edit(c)}>
                        Sửa
                      </button>
                      <button
                        className="btn sm danger"
                        onClick={async () => {
                          if (!confirm(`Xoá @${c.name}?`)) return;
                          await api.del(`/api/characters/${c.id}`);
                          void load();
                        }}
                      >
                        Xoá
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
