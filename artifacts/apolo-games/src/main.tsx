import { createRoot } from 'react-dom/client';

import App from './App';

import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

// Service worker: necessário para o app ser instalável (PWA).
// Só em produção — em desenvolvimento atrapalharia o hot reload do Vite.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* instalação continua possível sem SW em alguns browsers */
    });
  });
}
