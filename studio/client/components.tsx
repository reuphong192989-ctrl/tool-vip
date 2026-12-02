import { useMemo, useRef, useState } from 'react';
import { api, fileUrl, isVideo, type Job, type UploadedFile } from './api.ts';
import { useApp } from './App.tsx';
import { t } from './i18n.ts';

export const STATUS_LABEL: Record<string, string> = {
  queued: t('Chờ chạy'),
  waiting: t('Chờ job trước'),
  running: t('Đang chạy'),
  done: t('Xong'),
  failed: t('Lỗi'),
  canceled: t('Đã hủy'),
};

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, label]) => (
        <button key={v} type="button" className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Drop zone + picker. Uploads straight away and returns server paths. */
export function FileDrop({
  label,
  accept = 'image/*',
  multiple = true,
  folder = false,
  files,
  onChange,
  tagOf,
}: {
  label: string;
  accept?: string;
  multiple?: boolean;
  folder?: boolean;
  files: UploadedFile[];
  onChange: (files: UploadedFile[]) => void;
  tagOf?: (f: UploadedFile) => string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const { toast } = useApp();

  const add = async (list: FileList | File[]) => {
    const picked = [...list].filter((f) => accept === '*' || accept.split(',').some((a) => f.type.startsWith(a.replace('*', '').trim()) || f.name.toLowerCase().endsWith(a.trim())));
    if (!picked.length) return;
    setBusy(true);
    try {
      const up = await api.upload(picked);
      onChange(multiple ? [...files, ...up.filter((u) => !files.some((f) => f.path === u.path && f.name === u.name))] : up.slice(0, 1));
    } catch (e) {
      toast(t('Tải lên lỗi: {error}', { error: (e as Error).message }), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div
        className={`drop ${over ? 'over' : ''}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void add(e.dataTransfer.files);
        }}
      >
        {busy ? t('Đang tải lên…') : label}
        <input
          ref={input}
          type="file"
          hidden
          accept={accept}
          multiple={multiple}
          {...(folder ? { webkitdirectory: '' } : {})}
          onChange={(e) => {
            if (e.target.files) void add(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {files.length > 0 && (
        <div className="files">
          {files.map((f, i) => (
            <div className="f" key={f.path + f.name} title={f.name}>
              {isVideo(f.path) || isAudio(f.path) ? (
                <div className="thumb" style={{ width: 48, height: 48, display: 'grid', placeItems: 'center', fontSize: 18 }}>
                  {isAudio(f.path) ? '♪' : '▶'}
                </div>
              ) : (
                <img src={fileUrl(f.path)} alt={f.name} />
              )}
              {tagOf?.(f) && <span className="tag">{tagOf(f)}</span>}
              <button className="x" type="button" onClick={() => onChange(files.filter((_, k) => k !== i))}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const isAudio = (p: string) => /\.(mp3|wav|m4a|aac|ogg)$/i.test(p);

export function Media({ path, className, controls }: { path: string; className?: string; controls?: boolean }) {
  if (isAudio(path)) return controls ? <audio src={fileUrl(path)} controls preload="metadata" /> : <div className={className} style={{ display: 'grid', placeItems: 'center' }}>♪</div>;
  if (!/\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(path))
    return (
      <div className={className} style={{ display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 600 }} title={path.split('/').pop()}>
        {path.split('.').pop()?.toUpperCase()}
      </div>
    );
  return isVideo(path) ? (
    <video src={fileUrl(path)} className={className} controls={controls} muted={!controls} preload="metadata" playsInline />
  ) : (
    <img src={fileUrl(path)} className={className} loading="lazy" alt="" />
  );
}

export function QueueControls() {
  const { queue, toast } = useApp();
  const c = queue.state.counts;
  const act = (a: string) => api.post(`/api/queue/${a}`).catch((e) => toast(e.message, true));
  return (
    <div className="statusbar">
      {queue.state.paused ? (
        <button className="btn primary" onClick={() => act('run')}>
          {t('▶ Chạy')}
        </button>
      ) : (
        <button className="btn" onClick={() => act('pause')}>
          {t('❚❚ Tạm dừng')}
        </button>
      )}
      <button className="btn" onClick={() => act('stop')} title={t('Dừng và đưa các job đang chạy về hàng đợi')}>
        {t('■ Dừng')}
      </button>
      <span className="chip running">{t('Đang chạy {n}', { n: c.running ?? 0 })}</span>
      <span className="chip queued">{t('Hàng đợi {n}', { n: (c.queued ?? 0) + (c.waiting ?? 0) })}</span>
      <span className="chip done">{t('Xong {n}', { n: c.done ?? 0 })}</span>
      <span className="chip failed">{t('Lỗi {n}', { n: c.failed ?? 0 })}</span>
    </div>
  );
}

export function JobTable({ jobs, compact = false }: { jobs: Job[]; compact?: boolean }) {
  const { toast } = useApp();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('all');
  const shown = useMemo(() => {
    if (filter === 'all') return jobs;
    if (filter !== 'queued') return jobs.filter((j) => j.status === filter);
    // "Chờ" lists jobs in the order the queue will start them.
    return jobs
      .filter((j) => j.status === 'queued' || j.status === 'waiting')
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.createdAt - b.createdAt || a.index - b.index);
  }, [jobs, filter]);
  const openJob = jobs.find((j) => j.id === open);
  const ids = [...sel].filter((id) => jobs.some((j) => j.id === id));
  // Keep the table's order so "move to top" preserves the order the user sees.
  const movable = shown.filter((j) => sel.has(j.id) && (j.status === 'queued' || j.status === 'waiting')).map((j) => j.id);
  const act = async (path: string, list: string[], extra: Record<string, unknown> = {}) => {
    try {
      await api.post(path, { ids: list, ...extra });
      setSel(new Set());
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <Seg
          value={filter}
          onChange={setFilter}
          options={[
            ['all', t('Tất cả {n}', { n: jobs.length })],
            ['running', t('Đang chạy')],
            ['queued', t('Chờ')],
            ['done', t('Xong')],
            ['failed', t('Lỗi')],
          ]}
        />
        <div className="row">
          <button className="btn sm" disabled={!ids.length} onClick={() => act('/api/jobs/retry', ids)}>
            {t('↻ Chạy lại ({n})', { n: ids.length })}
          </button>
          <button className="btn sm" disabled={!ids.length} onClick={() => act('/api/jobs/cancel', ids)}>
            {t('Hủy')}
          </button>
          <button className="btn sm" disabled={!movable.length} title={t('Chạy các job đã chọn trước mọi job đang chờ')} onClick={() => act('/api/jobs/move', movable, { to: 'top' })}>
            {t('⤒ Lên đầu')}
          </button>
          <button className="btn sm" disabled={!movable.length} title={t('Để các job đã chọn chạy sau cùng')} onClick={() => act('/api/jobs/move', movable, { to: 'bottom' })}>
            {t('⤓ Xuống cuối')}
          </button>
          <button className="btn sm danger" disabled={!ids.length} onClick={() => act('/api/jobs/remove', ids)}>
            {t('Xoá khỏi danh sách')}
          </button>
          <button className="btn sm" onClick={() => act('/api/jobs/retry', jobs.filter((j) => j.status === 'failed').map((j) => j.id))}>
            {t('↻ Chạy lại mọi lỗi')}
          </button>
        </div>
      </div>
      <div className="scroll">
        {shown.length === 0 ? (
          <div className="empty">{t('Chưa có job nào.')}</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>
                  <input
                    type="checkbox"
                    checked={shown.length > 0 && shown.every((j) => sel.has(j.id))}
                    onChange={(e) => setSel(e.target.checked ? new Set(shown.map((j) => j.id)) : new Set())}
                  />
                </th>
                <th style={{ width: 36 }}>#</th>
                <th>{t('Kết quả')}</th>
                <th>Prompt</th>
                {!compact && <th>Model</th>}
                <th>{t('Trạng thái')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((j) => (
                <tr key={j.id} className={sel.has(j.id) ? 'sel' : ''} onClick={() => setOpen(j.id)} style={{ cursor: 'pointer' }}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={sel.has(j.id)} onChange={() => toggle(j.id)} />
                  </td>
                  <td className="hint">{j.index + 1}</td>
                  <td>
                    <div className="thumbs">
                      {j.outputs.slice(0, 3).map((o) => (
                        <Media key={o} path={o} className="thumb" />
                      ))}
                      {!j.outputs.length && <div className="thumb" />}
                      {j.outputs.length > 3 && <span className="hint">+{j.outputs.length - 3}</span>}
                    </div>
                  </td>
                  <td>
                    <div className="prompt-cell">{j.prompt.split('\n\nCharacters —')[0]}</div>
                    {j.deps.length > 0 && <div className="hint">{t('↳ dùng kết quả của {n} job trước', { n: j.deps.length })}</div>}
                  </td>
                  {!compact && (
                    <td className="hint">
                      {j.provider}
                      <br />
                      {j.model}
                    </td>
                  )}
                  <td>
                    <span className={`chip ${j.status}`}>{STATUS_LABEL[j.status]}</span>
                    {j.attempts > 1 && <span className="hint">{t(' · lần {n}', { n: j.attempts })}</span>}
                    {j.status === 'running' && (
                      <div className="progress">
                        <div style={{ width: `${Math.max(5, (j.progress ?? 0) * 100)}%` }} />
                      </div>
                    )}
                    {j.error && j.status !== 'done' && <div className="err-text" title={j.error}>{j.error}</div>}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {(j.status === 'failed' || j.status === 'canceled') && (
                      <button className="btn sm" onClick={() => act('/api/jobs/retry', [j.id])}>
                        ↻
                      </button>
                    )}
                    {['queued', 'waiting', 'running'].includes(j.status) && (
                      <button className="btn sm" onClick={() => act('/api/jobs/cancel', [j.id])}>
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {openJob && <JobDrawer job={openJob} onClose={() => setOpen(null)} />}
    </div>
  );
}

function JobDrawer({ job, onClose }: { job: Job; onClose: () => void }) {
  const copy = (t: string) => navigator.clipboard?.writeText(t);
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <div className="drawer">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>
            Job #{job.index + 1} · <span className={`chip ${job.status}`}>{STATUS_LABEL[job.status]}</span>
          </h2>
          <button className="btn sm" onClick={onClose}>
            {t('Đóng')}
          </button>
        </div>
        <div className="hint">
          {t('{provider} · {model} · lô {batch} · {n} lần chạy', { provider: job.provider, model: job.model, batch: job.batchId, n: job.attempts })}
        </div>
        {job.outputs.length > 0 && (
          <div className="media-grid">
            {job.outputs.map((o) => (
              <a key={o} href={fileUrl(o)} target="_blank" rel="noreferrer" onClick={(e) => isVideo(o) && e.preventDefault()}>
                <Media path={o} controls />
              </a>
            ))}
          </div>
        )}
        {job.error && <div className="panel" style={{ color: 'var(--err)' }}>{job.error}</div>}
        <div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{t('Prompt đã gửi')}</strong>
            <button className="btn sm" onClick={() => copy(job.prompt)}>
              {t('Sao chép')}
            </button>
          </div>
          <div className="log">{job.prompt}</div>
        </div>
        <div>
          <strong>{t('Thông số')}</strong>
          <div className="log">{JSON.stringify(job.params, null, 2)}</div>
        </div>
        {(job.refs.length > 0 || job.firstFrame) && (
          <div>
            <strong>{t('Ảnh đầu vào')}</strong>
            <div className="files">
              {job.firstFrame && (
                <div className="f">
                  <img src={fileUrl(job.firstFrame)} alt="" />
                  <span className="tag">{t('đầu')}</span>
                </div>
              )}
              {job.refs.map((r) => (
                <div className="f" key={r}>
                  <img src={fileUrl(r)} alt="" />
                </div>
              ))}
            </div>
          </div>
        )}
        <div>
          <strong>{t('Nhật ký')}</strong>
          <div className="log">{job.log.join('\n') || '—'}</div>
        </div>
      </div>
    </>
  );
}
