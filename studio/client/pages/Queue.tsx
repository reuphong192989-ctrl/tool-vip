import { useEffect, useMemo, useState } from 'react';
import { api, type BatchInfo } from '../api.ts';
import { useApp } from '../App.tsx';
import { JobTable, QueueControls } from '../components.tsx';

export function QueuePage() {
  const { queue, focusBatch, toast } = useApp();
  const [batch, setBatch] = useState(focusBatch || 'all');
  const [batches, setBatches] = useState<BatchInfo[]>([]);

  const jobsKey = queue.jobs.length + ':' + queue.state.counts.done + ':' + queue.state.counts.failed;
  useEffect(() => {
    void api.get<BatchInfo[]>('/api/batches').then(setBatches).catch(() => {});
  }, [jobsKey]);

  const jobs = useMemo(
    () => (batch === 'all' ? queue.jobs : queue.jobs.filter((j) => j.batchId === batch).sort((a, b) => a.index - b.index || a.createdAt - b.createdAt)),
    [queue.jobs, batch],
  );

  const creds = Object.entries(queue.state.credentials).filter(([, list]) => list.some((c) => c.active || c.coolingDownMs || c.disabled));

  return (
    <>
      <h1>Hàng đợi</h1>
      <p className="sub">Job chạy song song theo giới hạn của từng nhà cung cấp. Lỗi tạm thời tự thử lại; key bị giới hạn tốc độ được cho nghỉ, các key khác tiếp tục chạy.</p>
      <div className="panel stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <QueueControls />
          <div className="row">
            <select value={batch} onChange={(e) => setBatch(e.target.value)} style={{ width: 280 }}>
              <option value="all">Mọi lô ({queue.jobs.length} job)</option>
              {batches.map((b) => (
                <option key={b.batchId} value={b.batchId}>
                  {b.label ? `${b.label} · ` : ''}
                  {new Date(b.createdAt).toLocaleString('vi-VN')} · {b.counts.done ?? 0}/{b.total}
                </option>
              ))}
            </select>
            <button
              className="btn sm danger"
              onClick={() =>
                api
                  .post<{ removed: string[] }>('/api/jobs/remove', {})
                  .then((r) => toast(`Đã xoá ${r.removed.length} job đã xong khỏi danh sách (tệp vẫn còn trên máy)`))
                  .catch((e) => toast(e.message, true))
              }
            >
              Dọn job đã xong
            </button>
          </div>
        </div>
        {creds.length > 0 && (
          <div className="hint">
            {creds.map(([id, list]) => (
              <div key={id}>
                <strong>{id}</strong>:{' '}
                {list.map((c) => `${c.hint} ${c.disabled ? '(bị từ chối)' : c.coolingDownMs ? `(nghỉ ${Math.ceil(c.coolingDownMs / 1000)}s)` : `(${c.active} đang chạy)`}`).join(' · ')}
              </div>
            ))}
          </div>
        )}
        <JobTable jobs={jobs} />
      </div>
    </>
  );
}
