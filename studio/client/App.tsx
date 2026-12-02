import { createContext, useContext, useEffect, useState } from 'react';
import { BRIDGE_SITES, useBridge, useMeta, useQueue, type Meta } from './api.ts';
import { GeneratePage } from './pages/Generate.tsx';
import { StoryPage } from './pages/Story.tsx';
import { QueuePage } from './pages/Queue.tsx';
import { CharactersPage } from './pages/Characters.tsx';
import { ToolsPage } from './pages/Tools.tsx';
import { TimelinePage } from './pages/Timeline.tsx';
import { VoicePage } from './pages/Voice.tsx';
import { WorkflowPage } from './pages/Workflow.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { getTheme, setTheme, t, type Theme } from './i18n.ts';

type Page = 'generate' | 'workflow' | 'story' | 'voice' | 'timeline' | 'queue' | 'characters' | 'tools' | 'settings';

const PAGES: { id: Page; label: string; icon: string }[] = [
  { id: 'generate', label: 'Tạo hàng loạt', icon: '✦' },
  { id: 'workflow', label: 'Workflow', icon: '⛓' },
  { id: 'story', label: 'Story Machine', icon: '▤' },
  { id: 'voice', label: 'Voice Studio', icon: '♪' },
  { id: 'timeline', label: 'Timeline', icon: '▭' },
  { id: 'queue', label: 'Hàng đợi', icon: '☰' },
  { id: 'characters', label: 'Nhân vật', icon: '◉' },
  { id: 'tools', label: 'Công cụ video', icon: '✂' },
  { id: 'settings', label: 'Cài đặt & API', icon: '⚙' },
];

interface Ctx {
  meta: Meta | null;
  refreshMeta: () => void;
  queue: ReturnType<typeof useQueue>;
  toast: (msg: string, err?: boolean) => void;
  go: (p: Page, batchId?: string) => void;
  focusBatch: string;
}

const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

/** Tells you when Flow / Meta jobs wait for a Chrome tab, or when the extension stopped for a CAPTCHA / limit. */
function BridgeBanner() {
  const b = useBridge();
  if (!b) return null;
  const notes = (Object.keys(BRIDGE_SITES) as (keyof typeof BRIDGE_SITES)[]).flatMap((site) => {
    const s = b[site];
    const name = BRIDGE_SITES[site].name;
    if (s.state === 'blocked') return [t('{name}: tiện ích đang dừng chờ bạn ({message}). Xử lý trên tab đó rồi bấm Tiếp tục.', { name, message: s.message ?? '' })];
    if (s.waiting > 0 && !s.connected) return [t('{name}: {n} việc đang chờ tab Chrome. Mở {url}, đăng nhập và bấm Chạy trên tiện ích VIP Studio.', { name, n: s.waiting, url: BRIDGE_SITES[site].url })];
    return [];
  });
  if (!notes.length) return null;
  return (
    <div className="panel" style={{ background: 'var(--warn-soft)', color: 'var(--warn)', marginBottom: 12 }}>
      {notes.map((n) => (
        <div key={n}>{n}</div>
      ))}
    </div>
  );
}

export function App() {
  const [page, setPage] = useState<Page>(() => (localStorage.getItem('page') as Page) || 'generate');
  const [focusBatch, setFocusBatch] = useState('');
  const [toastMsg, setToast] = useState<{ msg: string; err: boolean } | null>(null);
  const { meta, error, refresh } = useMeta();
  const queue = useQueue();
  const [theme, setThemeState] = useState<Theme>(getTheme);
  const nextTheme = () => {
    const n: Theme = theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto';
    setTheme(n);
    setThemeState(n);
  };

  useEffect(() => {
    try {
      localStorage.setItem('page', page);
    } catch {
      /* private mode */
    }
  }, [page]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToast(null), toastMsg.err ? 7000 : 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const ctx: Ctx = {
    meta,
    refreshMeta: refresh,
    queue,
    toast: (msg, err = false) => setToast({ msg, err }),
    go: (p, batchId) => {
      setPage(p);
      if (batchId !== undefined) setFocusBatch(batchId);
    },
    focusBatch,
  };

  const c = queue.state.counts;
  const active = (c.running ?? 0) + (c.queued ?? 0) + (c.waiting ?? 0);

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <img className="logo" src="/logo.png" alt="" /> VIP Studio
          </div>
          {PAGES.map((p) => (
            <button key={p.id} className={`nav ${page === p.id ? 'active' : ''}`} onClick={() => setPage(p.id)}>
              <span style={{ width: 16, textAlign: 'center' }}>{p.icon}</span>
              {t(p.label)}
              {p.id === 'queue' && active > 0 && <span className="chip running" style={{ marginLeft: 'auto' }}>{active}</span>}
            </button>
          ))}
          <div className="foot">
            <span className={`dot ${queue.connected ? 'on' : ''}`} />
            <span style={{ flex: 1 }}>{queue.connected ? (queue.state.paused ? t('Đang tạm dừng') : t('Đã kết nối')) : t('Mất kết nối server')}</span>
            <button className="theme-btn" onClick={nextTheme} title={t(theme === 'light' ? 'Giao diện sáng' : theme === 'dark' ? 'Giao diện tối' : 'Giao diện theo hệ thống')}>
              {theme === 'light' ? '☀' : theme === 'dark' ? '☾' : '◐'}
            </button>
          </div>
        </aside>
        <main>
          <BridgeBanner />
          {error && <div className="panel" style={{ color: 'var(--err)', marginBottom: 12 }}>{t('Không tải được cấu hình: {error}', { error })}</div>}
          {!meta ? (
            <div className="empty">{t('Đang tải…')}</div>
          ) : page === 'generate' ? (
            <GeneratePage />
          ) : page === 'workflow' ? (
            <WorkflowPage />
          ) : page === 'story' ? (
            <StoryPage />
          ) : page === 'voice' ? (
            <VoicePage />
          ) : page === 'timeline' ? (
            <TimelinePage />
          ) : page === 'queue' ? (
            <QueuePage />
          ) : page === 'characters' ? (
            <CharactersPage />
          ) : page === 'tools' ? (
            <ToolsPage />
          ) : (
            <SettingsPage />
          )}
        </main>
      </div>
      {toastMsg && <div className={`toast ${toastMsg.err ? 'err' : ''}`}>{toastMsg.msg}</div>}
    </AppCtx.Provider>
  );
}
