import { useState } from 'react';
import { api, type Job, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, JobTable, Seg } from '../components.tsx';
import { sliceRanges, type SliceMode } from '../../server/cuts.ts';

type Op = 'concat' | 'slice' | 'frames' | 'lastFrame' | 'slideshow' | 'upscale';

const INFO: Record<Op, string> = {
  concat: 'Ghép các video theo thứ tự đã chọn, có thể cắt bỏ vài giây đầu/cuối mỗi video (ví dụ khung hình lặp khi nối cảnh) và thêm chuyển cảnh. Video khác kích thước được căn về khung của video đầu, video không có tiếng được chèn tiếng im lặng.',
  slice: 'Chia mỗi video: theo độ dài, thành N phần bằng nhau, lấy N đoạn ngẫu nhiên, cắt tại các mốc, hoặc chỉ lấy các khoảng A-B.',
  frames: 'Xuất ảnh JPG: cứ N giây một khung, N khung rải đều, hoặc một khung mỗi khi đổi cảnh.',
  lastFrame: 'Lấy khung hình cuối của mỗi video, để làm điểm mở đầu cho cảnh tiếp theo.',
  upscale:
    'Phóng to ảnh hoặc video 2×, 3× hoặc 4×. Real-ESRGAN (AI, chạy trên card đồ hoạ của máy) cho chi tiết sắc nét; ffmpeg chỉ phóng to và làm nét nhẹ, nhanh nhưng không thêm chi tiết. Video giữ nguyên tiếng.',
  slideshow: 'Ghép ảnh (hoặc clip ngắn) thành video theo file phụ đề: ảnh thứ N hiện trong lúc dòng phụ đề thứ N chạy. Ít ảnh hơn số dòng thì mỗi ảnh trải trên nhiều dòng liền nhau. Không có phụ đề thì mỗi ảnh hiện một số giây cố định.',
};

export function ToolsPage() {
  const { queue, toast } = useApp();
  const [op, setOp] = useState<Op>('concat');
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [every, setEvery] = useState(8);
  const [batchId, setBatchId] = useState('');
  const [sliceMode, setSliceMode] = useState<SliceMode>('every');
  const [count, setCount] = useState(5);
  const [minS, setMinS] = useState(2);
  const [maxS, setMaxS] = useState(5);
  const [cutText, setCutText] = useState('');
  const [framesMode, setFramesMode] = useState<'every' | 'count' | 'scene'>('every');
  const [threshold, setThreshold] = useState(0.3);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [transition, setTransition] = useState<'none' | 'fade' | 'crossfade'>('none');
  const [tDur, setTDur] = useState(0.5);

  // Syntax check for typed timestamps / ranges (whether they fit each video is checked when it runs).
  let cutError = '';
  if (op === 'slice' && (sliceMode === 'timestamps' || sliceMode === 'ranges')) {
    try {
      sliceRanges({ mode: sliceMode, text: cutText }, 1e9);
    } catch (e) {
      cutError = (e as Error).message;
    }
  }

  const run = async () => {
    try {
      const r = await api.post<{ batchId: string; jobs: Job[] }>('/api/tools', {
        op,
        inputs: files.map((f) => f.path),
        everySeconds: every,
        slice: op === 'slice' ? { mode: sliceMode, everySeconds: every, count, minSeconds: minS, maxSeconds: maxS, text: cutText } : undefined,
        frames: op === 'frames' ? { mode: framesMode, count, threshold } : undefined,
        join: op === 'concat' ? { trimStart, trimEnd, transition, duration: tDur } : undefined,
      });
      setBatchId(r.batchId);
      toast(`Đã thêm ${r.jobs.length} job`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const move = (i: number, d: number) => {
    const next = [...files];
    const [x] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + d)), 0, x);
    setFiles(next);
  };

  return (
    <>
      <h1>Công cụ video</h1>
      <p className="sub">Chạy trên máy bằng ffmpeg, trong cùng hàng đợi với các job AI.</p>
      <div className="grid-2">
        <div className="panel stack">
          <Seg
            value={op}
            onChange={setOp}
            options={[
              ['concat', 'Ghép'],
              ['slice', 'Chia đoạn'],
              ['frames', 'Xuất khung hình'],
              ['lastFrame', 'Khung cuối'],
              ['slideshow', 'Slideshow theo phụ đề'],
              ['upscale', 'Nâng độ phân giải'],
            ]}
          />
          <div className="hint">{INFO[op]}</div>
          {op === 'slideshow' ? (
            <SlideshowForm onQueued={setBatchId} />
          ) : op === 'upscale' ? (
            <UpscaleForm onQueued={setBatchId} />
          ) : (
            <>
          <FileDrop label="Thêm video (.mp4, .mov, .webm)" accept="video/*,.mp4,.mov,.webm" files={files} onChange={setFiles} />
          {op === 'concat' && files.length > 1 && (
            <div className="stack" style={{ gap: 4 }}>
              {files.map((f, i) => (
                <div className="row" key={f.path + i} style={{ justifyContent: 'space-between' }}>
                  <span className="hint">
                    {i + 1}. {f.name}
                  </span>
                  <span>
                    <button className="btn sm" disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>{' '}
                    <button className="btn sm" disabled={i === files.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {op === 'slice' && (
            <>
              <Seg
                value={sliceMode}
                onChange={setSliceMode}
                options={[
                  ['every', 'Theo độ dài'],
                  ['parts', 'Theo số phần'],
                  ['random', 'Ngẫu nhiên'],
                  ['timestamps', 'Theo mốc'],
                  ['ranges', 'Khoảng A-B'],
                ]}
              />
              <div className="fields">
                {sliceMode === 'every' && <NumField label="Độ dài mỗi đoạn (giây)" value={every} min={1} step={1} onChange={setEvery} />}
                {(sliceMode === 'parts' || sliceMode === 'random') && <NumField label={sliceMode === 'parts' ? 'Số phần bằng nhau' : 'Số đoạn'} value={count} min={1} step={1} onChange={setCount} />}
                {sliceMode === 'random' && (
                  <>
                    <NumField label="Ngắn nhất (giây)" value={minS} min={0.5} step={0.5} onChange={setMinS} />
                    <NumField label="Dài nhất (giây)" value={maxS} min={minS} step={0.5} onChange={setMaxS} />
                  </>
                )}
              </div>
              {(sliceMode === 'timestamps' || sliceMode === 'ranges') && (
                <label className="field">
                  {sliceMode === 'timestamps' ? 'Mốc cắt, cách nhau bằng dấu phẩy (giây hoặc phút:giây)' : 'Mỗi dòng một khoảng cần lấy'}
                  <textarea rows={3} value={cutText} onChange={(e) => setCutText(e.target.value)} placeholder={sliceMode === 'timestamps' ? '0:05, 0:12.5, 1:03' : '0:03-0:08\n1:00-1:10'} />
                  {cutText.trim() && cutError && <span className="hint" style={{ color: 'var(--err)' }}>{cutError}</span>}
                </label>
              )}
            </>
          )}
          {op === 'frames' && (
            <>
              <Seg
                value={framesMode}
                onChange={setFramesMode}
                options={[
                  ['every', 'Mỗi N giây'],
                  ['count', 'Theo số lượng'],
                  ['scene', 'Khi đổi cảnh'],
                ]}
              />
              <div className="fields">
                {framesMode === 'every' && <NumField label="Mỗi bao nhiêu giây lấy 1 khung" value={every} min={0.1} step={0.1} onChange={setEvery} />}
                {framesMode === 'count' && <NumField label="Số khung, rải đều" value={count} min={1} step={1} onChange={setCount} />}
                {framesMode === 'scene' && <NumField label="Độ nhạy (0.1 nhạy – 0.6 chỉ cảnh đổi hẳn)" value={threshold} min={0.05} max={0.9} step={0.05} onChange={setThreshold} />}
              </div>
            </>
          )}
          {op === 'concat' && (
            <div className="fields">
              <NumField label="Cắt bỏ đầu mỗi video (giây)" value={trimStart} min={0} step={0.1} onChange={setTrimStart} />
              <NumField label="Cắt bỏ cuối mỗi video (giây)" value={trimEnd} min={0} step={0.1} onChange={setTrimEnd} />
              <label className="field">
                Chuyển cảnh
                <select value={transition} onChange={(e) => setTransition(e.target.value as typeof transition)}>
                  <option value="none">Cắt thẳng</option>
                  <option value="fade">Mờ qua đen</option>
                  <option value="crossfade">Hoà vào nhau</option>
                </select>
              </label>
              {transition !== 'none' && <NumField label="Thời gian chuyển (giây)" value={tDur} min={0.1} max={2} step={0.1} onChange={setTDur} />}
            </div>
          )}
          <button className="btn primary" disabled={!files.length || (op === 'concat' && files.length < 2) || !!cutError} onClick={run}>
            Chạy
          </button>
            </>
          )}
        </div>
        <div className="panel">{batchId ? <JobTable jobs={queue.jobs.filter((j) => j.batchId === batchId)} compact /> : <div className="empty">Kết quả sẽ hiện ở đây.</div>}</div>
      </div>
    </>
  );
}

function NumField({ label, value, onChange, min, max, step }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <label className="field">
      {label}
      <input type="number" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function UpscaleForm({ onQueued }: { onQueued: (batchId: string) => void }) {
  const { toast, meta } = useApp();
  const has = !!meta?.tools?.realesrgan;
  const models = meta?.tools?.realesrganModels ?? [];
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [engine, setEngine] = useState<'realesrgan' | 'ffmpeg'>(has ? 'realesrgan' : 'ffmpeg');
  const [scale, setScale] = useState('2');
  const [model, setModel] = useState(models[0] ?? 'realesrgan-x4plus');

  const run = async () => {
    try {
      const r = await api.post<{ batchId: string; jobs: Job[] }>('/api/tools', {
        op: 'upscale',
        inputs: files.map((f) => f.path),
        engine,
        scale: Number(scale),
        model: engine === 'realesrgan' ? model : undefined,
      });
      onQueued(r.batchId);
      toast(`Đã thêm ${r.jobs.length} job`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <>
      <FileDrop label="Thêm ảnh hoặc video" accept="image/*,video/*,.mp4,.mov,.webm" files={files} onChange={setFiles} />
      <Seg
        value={engine}
        onChange={setEngine}
        options={[
          ['realesrgan', 'Real-ESRGAN (AI)'],
          ['ffmpeg', 'ffmpeg (nhanh)'],
        ]}
      />
      {engine === 'realesrgan' && !has && (
        <div className="hint" style={{ color: 'var(--warn)' }}>
          Chưa thấy Real-ESRGAN trên máy. Tải bản <code>realesrgan-ncnn-vulkan</code> (Windows/macOS/Linux) từ trang Real-ESRGAN trên GitHub, giải nén, rồi chạy studio với biến{' '}
          <code>REALESRGAN_PATH</code> trỏ tới tệp chạy (thư mục <code>models</code> để cạnh nó). Khởi động lại studio sau khi cài.
        </div>
      )}
      <div className="fields">
        <label className="field">
          Hệ số
          <select value={scale} onChange={(e) => setScale(e.target.value)}>
            <option value="2">2×</option>
            <option value="3">3×</option>
            <option value="4">4×</option>
          </select>
        </label>
        {engine === 'realesrgan' && (
          <label className="field">
            Model
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m} value={m}>
                  {m === 'realesrgan-x4plus' ? 'Ảnh thật (x4plus)' : m === 'realesrgan-x4plus-anime' ? 'Anime / minh hoạ' : 'Video anime (nhanh)'}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {engine === 'realesrgan' && <div className="hint">Video được xử lý từng khung hình: 1 giây video 30 fps là 30 ảnh, có thể mất vài phút.</div>}
      <button className="btn primary" disabled={!files.length || (engine === 'realesrgan' && !has)} onClick={run}>
        Nâng độ phân giải
      </button>
    </>
  );
}

const countCues = (srt: string) => (srt.match(/\d+:\d{1,2}:\d{1,2}[,.]\d{1,3}\s*-->/g) ?? []).length;

function SlideshowForm({ onQueued }: { onQueued: (batchId: string) => void }) {
  const { toast } = useApp();
  const [items, setItems] = useState<UploadedFile[]>([]);
  const [audio, setAudio] = useState<UploadedFile[]>([]);
  const [srt, setSrt] = useState('');
  const [seconds, setSeconds] = useState(4);
  const [effect, setEffect] = useState('mixed');
  const [fade, setFade] = useState(0.3);
  const [aspect, setAspect] = useState('16:9');
  const [size, setSize] = useState(1080);
  const [burn, setBurn] = useState(true);
  const [fontSize, setFontSize] = useState(18);
  const cues = countCues(srt);

  const run = async () => {
    try {
      const r = await api.post<{ batchId: string; jobs: Job[] }>('/api/slideshow', {
        inputs: items.map((f) => f.path),
        audio: audio[0]?.path,
        srt,
        secondsPerItem: seconds,
        effect,
        fade,
        aspectRatio: aspect,
        size,
        burnSubtitles: burn,
        fontSize,
      });
      onQueued(r.batchId);
      toast('Đã thêm job slideshow');
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <>
      <FileDrop label="Ảnh hoặc clip theo thứ tự (đặt tên 1.png, 2.png… để giữ đúng thứ tự)" accept="image/*,video/*" files={items} onChange={(f) => setItems([...f].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })))} />
      <label className="field">
        Phụ đề .srt (tuỳ chọn)
        <textarea rows={5} value={srt} onChange={(e) => setSrt(e.target.value)} placeholder={'1\n00:00:00,000 --> 00:00:03,000\nDòng đầu tiên\n\n2\n00:00:03,000 --> 00:00:07,500\nDòng thứ hai'} />
      </label>
      <div className="row">
        <label className="btn sm">
          Mở file .srt
          <input type="file" hidden accept=".srt,text/plain" onChange={async (e) => e.target.files?.[0] && setSrt(await e.target.files[0].text())} />
        </label>
        <span className="hint">
          {items.length} ảnh/clip · {cues} dòng phụ đề
          {cues > 0 && items.length > cues ? ` · ${items.length - cues} ảnh cuối không dùng` : ''}
        </span>
      </div>
      <FileDrop label="Âm thanh: lời đọc hoặc nhạc (.mp3, .wav, .m4a) — tuỳ chọn" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" multiple={false} files={audio} onChange={setAudio} />
      <div className="fields">
        <label className="field">
          Hiệu ứng chuyển động
          <select value={effect} onChange={(e) => setEffect(e.target.value)}>
            <option value="mixed">Xen kẽ (zoom, lia)</option>
            <option value="zoomIn">Zoom vào</option>
            <option value="zoomOut">Zoom ra</option>
            <option value="panRight">Lia sang phải</option>
            <option value="panLeft">Lia sang trái</option>
            <option value="none">Đứng yên</option>
          </select>
        </label>
        <label className="field">
          Mờ dần giữa ảnh (giây)
          <input type="number" min={0} max={1.5} step={0.1} value={fade} onChange={(e) => setFade(Number(e.target.value))} />
        </label>
        <label className="field">
          Tỷ lệ
          <select value={aspect} onChange={(e) => setAspect(e.target.value)}>
            <option value="16:9">16:9 ngang</option>
            <option value="9:16">9:16 dọc</option>
            <option value="1:1">1:1 vuông</option>
            <option value="4:5">4:5</option>
          </select>
        </label>
        <label className="field">
          Độ phân giải
          <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
            <option value={1080}>1080p</option>
            <option value={720}>720p</option>
          </select>
        </label>
        {!cues && (
          <label className="field">
            Giây mỗi ảnh
            <input type="number" min={0.5} step={0.5} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} />
          </label>
        )}
      </div>
      {cues > 0 && (
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={burn} onChange={(e) => setBurn(e.target.checked)} /> Chèn phụ đề vào video
          </label>
          {burn && (
            <select value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} style={{ width: 130 }}>
              <option value={14}>Chữ nhỏ</option>
              <option value={18}>Chữ vừa</option>
              <option value={24}>Chữ lớn</option>
            </select>
          )}
        </div>
      )}
      <button className="btn primary" disabled={!items.length} onClick={run}>
        Tạo slideshow
      </button>
    </>
  );
}
