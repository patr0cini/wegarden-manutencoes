import { useEffect, useState } from 'react';

// rotas simples por # (funcionam em qualquer alojamento estático)
export function useRota() {
  const ler = () => (window.location.hash.replace(/^#/, '') || '/').split('?')[0];
  const [rota, setRota] = useState(ler);
  useEffect(() => {
    const f = () => setRota(ler());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return rota;
}

export function ir(caminho) {
  window.location.hash = caminho;
}
