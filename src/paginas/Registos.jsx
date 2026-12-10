import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, somaDias, isoDia, deLocal, dataLonga } from '../lib/datas.js';
import EditorRegisto from '../componentes/EditorRegisto.jsx';

export default function Registos() {
  const ref = useReferencias();
  const hoje = hojeLisboa();
  const [de, setDe] = useState(isoDia(somaDias(hoje, -30)));
  const [ate, setAte] = useState(isoDia(hoje));
  const [equipa, setEquipa] = useState('');
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState(null);
  const [aberto, setAberto] = useState(null); // {registo} | {novo: true}
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let q = supabase.from('mnt_registos').select('*, mnt_registo_pessoas(*)').gte('data', de).lte('data', ate).order('data', { ascending: false }).order('criado_em', { ascending: false });
    if (equipa) q = q.eq('equipa_id', equipa);
    setLista(null);
    q.then(({ data, error }) => { if (error) setErro(error.message); else setLista(data); });
  }, [de, ate, equipa, versao]);

  const nome = (p) => p.nome_livre || ref.pessoa[p.pessoa_id]?.nome || '?';
  const horas = (r) => (r.mnt_registo_pessoas || []).reduce((s, p) => s + Number(p.horas), 0);

  function exportar() {
    const linhas = [['Data', 'Equipa', 'Jardim', 'Cliente', 'Pessoa', 'Horas', 'Início', 'Fim', 'Viatura', 'Trabalhos', 'Notas']];
    for (const r of lista) {
      const j = ref.jardim[r.jardim_id];
      for (const p of r.mnt_registo_pessoas.length ? r.mnt_registo_pessoas : [{}]) {
        linhas.push([r.data, ref.equipa[r.equipa_id]?.nome || '', j?.nome || '', ref.cliente[j?.cliente_id]?.nome || '', p.horas != null ? nome(p) : '', p.horas != null ? String(p.horas).replace('.', ',') : '',
          (r.hora_inicio || '').slice(0, 5), (r.hora_fim || '').slice(0, 5), ref.viatura[r.viatura_id]?.nome || '', (r.trabalhos || []).join(', '), r.notas || '']);
      }
    }
    const csv = '﻿' + linhas.map((l) => l.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `registos_${de}_${ate}.csv`;
    a.click();
  }

  const total = lista ? lista.reduce((s, r) => s + horas(r), 0) : 0;

  return (
    <>
      <div className="topo">
        <div><div className="sobre">{lista ? `${lista.length} visitas · ${total.toLocaleString('pt-PT')} horas` : 'A carregar'}</div><h1>Registos das equipas</h1></div>
        <div className="acoes">
          <label className="mudo">De <input type="date" value={de} onChange={(e) => setDe(e.target.value)} style={{ minHeight: 40, border: '1px solid var(--borda)', borderRadius: 10, padding: '0 8px' }} /></label>
          <label className="mudo">até <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} style={{ minHeight: 40, border: '1px solid var(--borda)', borderRadius: 10, padding: '0 8px' }} /></label>
          <select value={equipa} onChange={(e) => setEquipa(e.target.value)} aria-label="Equipa" style={{ minHeight: 40, border: '1px solid var(--borda)', borderRadius: 10, padding: '0 8px' }}>
            <option value="">Todas as equipas</option>
            {ref.equipas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
          <button className="btn" onClick={exportar} disabled={!lista?.length}>Exportar para Excel (CSV)</button>
          <button className="btn prim" onClick={() => setAberto({ novo: true })}>+ Registo</button>
        </div>
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Data</th><th>Equipa</th><th>Jardim</th><th>Pessoas e horas</th><th>Trabalhos e notas</th><th></th></tr></thead>
          <tbody>
            {(lista || []).map((r) => {
              const j = ref.jardim[r.jardim_id];
              return (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{dataLonga(deLocal(r.data))}{r.data_prevista && r.data_prevista !== r.data ? <div className="mudo">previsto {r.data_prevista}</div> : null}</td>
                  <td>{ref.equipa[r.equipa_id]?.nome || '—'}</td>
                  <td><a href={'#/jardins/' + r.jardim_id}>{j?.nome}</a>{!r.intervencao_id && <div><span className="pilula aviso">fora do plano</span></div>}</td>
                  <td>{(r.mnt_registo_pessoas || []).map((p) => `${nome(p)} ${Number(p.horas).toLocaleString('pt-PT')}h`).join(', ')}<div className="mudo">{horas(r).toLocaleString('pt-PT')}h{r.hora_inicio ? ` · ${r.hora_inicio.slice(0, 5)}–${(r.hora_fim || '').slice(0, 5)}` : ''}</div></td>
                  <td>{(r.trabalhos || []).join(', ')}{r.notas && <div className="mudo">{r.notas}</div>}</td>
                  <td><button className="btn peq" onClick={() => setAberto({ registo: r })}>Editar</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {lista && !lista.length && <p className="mudo" style={{ padding: 16 }}>Sem registos neste período.</p>}
      </div>
      {aberto && <EditorRegisto registo={aberto.registo || null} aoFechar={(mudou) => { setAberto(null); if (mudou) setVersao(versao + 1); }} />}
    </>
  );
}
