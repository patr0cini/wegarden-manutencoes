import { useEffect, useState } from 'react';

// verdadeiro em ecrãs estreitos (telemóvel)
export function useEstreito(largura = 760) {
  const q = `(max-width: ${largura}px)`;
  const [estreito, setEstreito] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setEstreito(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [q]);
  return estreito;
}
