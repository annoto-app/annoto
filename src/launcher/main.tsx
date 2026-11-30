import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/annoto/styles.css';
import '../styles/app.css';
import './launcher.css';
import { Launcher } from './Launcher';

async function start(): Promise<void> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('preview')) {
    (await import('./preview')).installPreview();
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Launcher />
    </StrictMode>,
  );
}

void start();
