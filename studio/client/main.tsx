import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';
import { applyTheme } from './i18n.ts';

applyTheme();

createRoot(document.getElementById('root')!).render(<App />);
