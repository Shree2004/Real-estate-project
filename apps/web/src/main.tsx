import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// It has come: see index.html. (Files that go missing later are for components/Mishap.tsx.)
try {
  sessionStorage.removeItem('re:again');
} catch {
  /* this browser keeps nothing */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
