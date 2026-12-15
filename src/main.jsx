import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// aberta pelo ícone no ecrã do telemóvel: volta ao link da equipa guardado
try {
  const link = localStorage.getItem('wgm_link_equipa');
  if (/[?&]app=1/.test(location.search) && (!location.hash || location.hash === '#/') && link) location.hash = '#/e/' + link;
} catch { /* sem armazenamento */ }

createRoot(document.getElementById('root')).render(<App />);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// No telemóvel as tabelas passam a cartões: cada célula leva o nome da sua coluna.
let pendente = false;
function rotularTabelas() {
  pendente = false;
  for (const t of document.querySelectorAll('table.t:not(.tn)')) {
    const nomes = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    for (const tr of t.querySelectorAll('tbody tr')) {
      [...tr.children].forEach((td, i) => {
        const n = nomes[i] || '';
        if (td.getAttribute('data-rotulo') !== n) td.setAttribute('data-rotulo', n);
      });
    }
  }
}
new MutationObserver(() => { if (!pendente) { pendente = true; requestAnimationFrame(rotularTabelas); } })
  .observe(document.body, { childList: true, subtree: true });
