import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useReferencias } from '../lib/referencias.jsx';

const norm = (x) => (x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// procura de jardim ou cliente a partir de qualquer página (Ctrl+K ou /)
export default function ProcuraRapida() {
  const ref = useReferencias();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [aberta, setAberta] = useState(false);
  const campo = useRef(null);

  useEffect(() => {
    const tecla = (e) => {
      const escrever = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !escrever)) {
        e.preventDefault();
        campo.current?.focus();
        campo.current?.select();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  const res = useMemo(() => {
    const t = norm(q.trim());
    if (t.length < 2) return [];
    const out = [];
    for (const j of ref.jardins) {
      const cli = ref.cliente[j.cliente_id]?.nome || '';
      const alvo = norm(j.nome + ' ' + cli + ' ' + (j.morada || ''));
      if (!t.split(/\s+/).every((p) => alvo.includes(p))) continue;
      const peso = norm(j.nome).startsWith(t) ? 0 : norm(j.nome).includes(t) ? 1 : 2;
      out.push({ peso, j, cli });
    }
    out.sort((a, b) => a.peso - b.peso || (a.j.ativo === b.j.ativo ? 0 : a.j.ativo ? -1 : 1) || a.j.nome.localeCompare(b.j.nome, 'pt'));
    return out.slice(0, 8);
  }, [q, ref.jardins]);

  function ir(r) {
    location.hash = '#/jardins/' + r.j.id;
    setQ('');
    setAberta(false);
    campo.current?.blur();
  }

  return (
    <div className="procura" role="search">
      <input
        ref={campo}
        type="search"
        value={q}
        placeholder="Procurar jardim ou cliente…"
        aria-label="Procurar jardim ou cliente"
        aria-expanded={aberta && res.length > 0}
        aria-controls="procura-lista"
        onChange={(e) => { setQ(e.target.value); setSel(0); setAberta(true); }}
        onFocus={() => setAberta(true)}
        onBlur={() => setTimeout(() => setAberta(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(res.length - 1, s + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
          else if (e.key === 'Enter' && res[sel]) ir(res[sel]);
          else if (e.key === 'Escape') { setQ(''); campo.current.blur(); }
        }}
      />
      {aberta && q.trim().length >= 2 && (
        <ul id="procura-lista" className="procura-lista" role="listbox">
          {!res.length && <li className="vazio">Nada encontrado.</li>}
          {res.map((r, i) => (
            <li key={r.j.id} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); ir(r); }} onMouseEnter={() => setSel(i)}>
              <strong>{r.j.nome}</strong>{!r.j.ativo && <em> · inativo</em>}
              {(r.cli || r.j.morada) && <small>{[r.cli, r.j.morada].filter(Boolean).join(' · ')}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
