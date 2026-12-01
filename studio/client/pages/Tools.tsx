import { useState } from 'react';
import { api, type Job, type UploadedFile } from '../api.ts';
import { useApp } from '../App.tsx';
import { FileDrop, JobTable, Seg } from '../components.tsx';

type Op = 'concat' | 'slice' | 'frames' | 'lastFrame';

const INFO: Record<Op, string> = {
  concat: 'Ghép các video theo thứ tự đã chọn. Video khác kích thước được tự căn về khung của video đầu, video không có tiếng được chèn tiếng im lặng.',
  slice: 'Chia mỗi video thành các đoạn dài N giây.',
  frames: 'Xuất ảnh JPG, cứ N giây một khung hình.',
  lastFrame: 'Lấy khung hình cuối của mỗi video, để làm điểm mở đầu cho cảnh tiếp theo.',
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
            ]}
          />
          <div className="hint">{INFO[op]}</div>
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
        </div>
        <div className="panel">{batchId ? <JobTable jobs={queue.jobs.filter((j) => j.batchId === batchId)} compact /> : <div className="empty">Kết quả sẽ hiện ở đây.</div>}</div>
      </div>
    </>
  );
}
