import React, { useState } from 'react';
import { useReferencias } from '../lib/referencias.jsx';
import { ir } from '../lib/rota.js';
import Clientes from './Clientes.jsx';

export default function Jardins() {
  const ref = useReferencias();
  const [q, setQ] = useState('');
  const [equipa, setEquipa] = useState('');
  const [vista, setVista] = useState('jardins');
  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const lista = ref.jardins
    .filter((j) => j.ativo)
    .filter((j) => !q || norm(j.nome).includes(norm(q)) || norm(ref.cliente[j.cliente_id]?.nome).includes(norm(q)))
    .filter((j) => !equipa || j.equipa_habitual_id === equipa);

  return (
    <>
      <div className="topo">
        <div><div className="sobre">{ref.jardins.filter((j) => j.ativo).length} jardins · {ref.clientes.length} clientes</div><h1>Clientes e jardins</h1></div>
        <div className="segmentos" role="tablist" aria-label="Vista">
          <button role="tab" aria-selected={vista === 'jardins'} className={vista === 'jardins' ? 'on' : ''} onClick={() => setVista('jardins')}>Jardins</button>
          <button role="tab" aria-selected={vista === 'clientes'} className={vista === 'clientes' ? 'on' : ''} onClick={() => setVista('clientes')}>Clientes</button>
        </div>
      </div>
      {vista === 'clientes' ? <Clientes /> : <>
      <div className="topo">
        <div />
        <div className="acoes">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar jardim ou cliente…" aria-label="Procurar" style={{ minHeight: 44, padding: '0 12px', border: '1px solid var(--borda)', borderRadius: 10, minWidth: 260 }} />
          <select value={equipa} onChange={(e) => setEquipa(e.target.value)} aria-label="Equipa" style={{ minHeight: 44, padding: '0 10px', border: '1px solid var(--borda)', borderRadius: 10 }}>
            <option value="">Todas as equipas</option>
            {ref.equipas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
        </div>
      </div>
      <div className="cartao" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="t">
          <thead><tr><th>Jardim</th><th>Cliente</th><th>Equipa habitual</th><th>Morada</th></tr></thead>
          <tbody>
            {lista.map((j) => {
              const e = ref.equipa[j.equipa_habitual_id];
              const c = ref.cliente[j.cliente_id];
              return (
                <tr key={j.id} className="clicavel" onClick={() => ir('/jardins/' + j.id)}>
                  <td><a href={'#/jardins/' + j.id} onClick={(ev) => ev.stopPropagation()} style={{ fontWeight: 600 }}>{j.nome}</a></td>
                  <td>{c && c.nome !== j.nome ? c.nome : <span className="mudo">—</span>}</td>
                  <td>{e ? <><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: e.cor, marginRight: 6 }} />{e.nome}</> : '—'}</td>
                  <td className="mudo">{j.morada || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!lista.length && <p className="mudo" style={{ padding: 16 }}>Nenhum jardim encontrado.</p>}
      </div>
      </>}
    </>
  );
}
