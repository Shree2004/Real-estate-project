import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// A newer version went online while this page was open, and a file it asks for is gone: load the page
// afresh. Not twice in a row, should something else be wrong.
window.addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('re:afresh') ?? 0);
  if (Date.now() - last < 30_000 || !navigator.onLine) return;
  sessionStorage.setItem('re:afresh', String(Date.now()));
  e.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
