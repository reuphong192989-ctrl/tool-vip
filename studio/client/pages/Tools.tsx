import { useState } from 'react';
import { api, type Job, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, JobTable, Seg } from '../components.tsx';

type Op = 'concat' | 'slice' | 'frames' | 'lastFrame' | 'slideshow';

const INFO: Record<Op, string> = {
  concat: 'Ghép các video theo thứ tự đã chọn. Video khác kích thước được tự căn về khung của video đầu, video không có tiếng được chèn tiếng im lặng.',
  slice: 'Chia mỗi video thành các đoạn dài N giây.',
  frames: 'Xuất ảnh JPG, cứ N giây một khung hình.',
  lastFrame: 'Lấy khung hình cuối của mỗi video, để làm điểm mở đầu cho cảnh tiếp theo.',
  slideshow: 'Ghép ảnh (hoặc clip ngắn) thành video theo file phụ đề: ảnh thứ N hiện trong lúc dòng phụ đề thứ N chạy. Ít ảnh hơn số dòng thì mỗi ảnh trải trên nhiều dòng liền nhau. Không có phụ đề thì mỗi ảnh hiện một số giây cố định.',
};

export function ToolsPage() {
  const { queue, toast } = useApp();
  const [op, setOp] = useState<Op>('concat');
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [every, setEvery] = useState(8);
  const [batchId, setBatchId] = useState('');

  const run = async () => {
    try {
      const r = await api.post<{ batchId: string; jobs: Job[] }>('/api/tools', { op, inputs: files.map((f) => f.path), everySeconds: every });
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
            ]}
          />
          <div className="hint">{INFO[op]}</div>
          {op === 'slideshow' ? (
            <SlideshowForm onQueued={setBatchId} />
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
          {(op === 'slice' || op === 'frames') && (
            <label className="field">
              {op === 'slice' ? 'Độ dài mỗi đoạn (giây)' : 'Mỗi bao nhiêu giây lấy 1 khung'}
              <input type="number" min={op === 'slice' ? 1 : 0.1} step={op === 'slice' ? 1 : 0.1} value={every} onChange={(e) => setEvery(Number(e.target.value))} />
            </label>
          )}
          <button className="btn primary" disabled={!files.length || (op === 'concat' && files.length < 2)} onClick={run}>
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
