import React, { useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, somaDias, isoDia, deLocal, dataLonga, diaSemana } from '../lib/datas.js';
import { todas, descarregarCSV } from '../lib/paginar.js';
import { TIPOS_AUSENCIA } from '../lib/ausencias.js';
import { urlFotoRegisto, momentoFoto } from '../lib/fotosRegisto.js';
import EditorRegisto from '../componentes/EditorRegisto.jsx';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const fmt = (n) => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 2 });
const campo = { minHeight: 40, border: '1px solid var(--borda)', borderRadius: 10, padding: '0 8px', background: '#fff' };

export default function Registos() {
  const rota = location.hash;
  const separador = rota.includes('/registos/pessoas') ? 'pessoas' : 'visitas';
  return (
    <>
      <nav className="segmentos" aria-label="Registos" style={{ marginBottom: 12 }}>
        <a href="#/registos" className={separador === 'visitas' ? 'on' : ''}>Visitas registadas</a>
        <a href="#/registos/pessoas" className={separador === 'pessoas' ? 'on' : ''}>Horas por pessoa</a>
      </nav>
      {separador === 'visitas' ? <Visitas /> : <HorasPorPessoa />}
    </>
  );
}

function Visitas() {
  const ref = useReferencias();
  const hoje = hojeLisboa();
  const [de, setDe] = useState(isoDia(somaDias(hoje, -30)));
  const [ate, setAte] = useState(isoDia(hoje));
  const [equipa, setEquipa] = useState('');
  const [jardim, setJardim] = useState('');
  const [pessoa, setPessoa] = useState('');
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [versao, setVersao] = useState(0);
  const [foto, setFoto] = useState(null);

  useEffect(() => {
    setLista(null);
    setErro(null);
    todas(() => {
      let q = supabase.from('mnt_registos').select('*, mnt_registo_pessoas(*)').gte('data', de).lte('data', ate).order('data', { ascending: false }).order('criado_em', { ascending: false }).order('id');
      if (equipa) q = q.eq('equipa_id', equipa);
      if (jardim) q = q.eq('jardim_id', jardim);
      return q;
    }).then(setLista).catch((e) => setErro(mensagemErro(e)));
  }, [de, ate, equipa, jardim, versao]);

  const nome = (p) => p.nome_livre || ref.pessoa[p.pessoa_id]?.nome || '?';
  const filtrada = useMemo(() => (lista || []).filter((r) => !pessoa || (r.mnt_registo_pessoas || []).some((p) => (p.pessoa_id || 'livre:' + p.nome_livre) === pessoa)), [lista, pessoa]);
  const horasDe = (r) => (r.mnt_registo_pessoas || []).filter((p) => !pessoa || (p.pessoa_id || 'livre:' + p.nome_livre) === pessoa).reduce((s, p) => s + Number(p.horas), 0);
  const total = filtrada.reduce((s, r) => s + horasDe(r), 0);

  function exportar() {
    const linhas = [['Data', 'Equipa', 'Jardim', 'Cliente', 'Pessoa', 'Horas', 'Início', 'Fim', 'Viatura', 'Trabalhos', 'Notas', 'Fotografias']];
    for (const r of filtrada) {
      const j = ref.jardim[r.jardim_id];
      const ps = (r.mnt_registo_pessoas || []).filter((p) => !pessoa || (p.pessoa_id || 'livre:' + p.nome_livre) === pessoa);
      for (const p of ps.length ? ps : [{}]) {
        linhas.push([r.data, ref.equipa[r.equipa_id]?.nome || '', j?.nome || '', ref.cliente[j?.cliente_id]?.nome || '', p.horas != null ? nome(p) : '', p.horas != null ? String(p.horas).replace('.', ',') : '',
          (r.hora_inicio || '').slice(0, 5), (r.hora_fim || '').slice(0, 5), ref.viatura[r.viatura_id]?.nome || '', (r.trabalhos || []).join(', '), r.notas || '', (r.fotos || []).length]);
      }
    }
    descarregarCSV(linhas, `registos_${de}_${ate}.csv`);
  }

  // pessoas que aparecem nos registos (incluindo nomes escritos à mão)
  const pessoasLista = useMemo(() => {
    const m = new Map(ref.pessoas.map((p) => [p.id, p.nome]));
    for (const r of lista || []) for (const p of r.mnt_registo_pessoas || []) if (p.nome_livre) m.set('livre:' + p.nome_livre, p.nome_livre + ' (escrito à mão)');
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'pt'));
  }, [lista, ref.pessoas]);

  return (
    <>
      <div className="topo">
        <div><div className="sobre">{lista ? `${filtrada.length} visitas · ${fmt(total)} horas${pessoa ? ' de ' + pessoasLista.find(([k]) => k === pessoa)?.[1] : ''}` : 'A carregar'}</div><h1>Registos das equipas</h1></div>
        <div className="acoes">
          <button className="btn" onClick={exportar} disabled={!filtrada.length}>Exportar para Excel (CSV)</button>
          <button className="btn prim" onClick={() => setAberto({ novo: true })}>+ Registo</button>
        </div>
      </div>
      <div className="filtros">
        <label className="mudo">De <input type="date" value={de} onChange={(e) => setDe(e.target.value)} style={campo} /></label>
        <label className="mudo">até <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} style={campo} /></label>
        <select value={equipa} onChange={(e) => setEquipa(e.target.value)} aria-label="Equipa" style={campo}>
          <option value="">Todas as equipas</option>
          {ref.equipas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </select>
        <select value={jardim} onChange={(e) => setJardim(e.target.value)} aria-label="Jardim" style={{ ...campo, maxWidth: 260 }}>
          <option value="">Todos os jardins</option>
          {ref.jardins.map((j) => <option key={j.id} value={j.id}>{j.nome}</option>)}
        </select>
        <select value={pessoa} onChange={(e) => setPessoa(e.target.value)} aria-label="Pessoa" style={campo}>
          <option value="">Todas as pessoas</option>
          {pessoasLista.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
        {(equipa || jardim || pessoa) && <button className="btn peq" onClick={() => { setEquipa(''); setJardim(''); setPessoa(''); }}>Limpar filtros</button>}
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Data</th><th>Equipa</th><th>Jardim</th><th>Pessoas e horas</th><th>Trabalhos e notas</th><th></th></tr></thead>
          <tbody>
            {filtrada.map((r) => {
              const j = ref.jardim[r.jardim_id];
              return (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{dataLonga(deLocal(r.data))}{r.data_prevista && r.data_prevista !== r.data ? <div className="mudo">previsto {r.data_prevista}</div> : null}</td>
                  <td>{ref.equipa[r.equipa_id]?.nome || '—'}</td>
                  <td><a href={'#/jardins/' + r.jardim_id}>{j?.nome}</a>{!r.intervencao_id && <div><span className="pilula aviso">fora do plano</span></div>}</td>
                  <td>{(r.mnt_registo_pessoas || []).map((p) => `${nome(p)} ${fmt(p.horas)}h`).join(', ')}<div className="mudo">{fmt(horasDe(r))}h{r.hora_inicio ? ` · ${r.hora_inicio.slice(0, 5)}–${(r.hora_fim || '').slice(0, 5)}` : ''}</div></td>
                  <td>
                    {(r.trabalhos || []).join(', ')}{r.notas && <div className="mudo">{r.notas}</div>}
                    {r.fotos?.length > 0 && <div className="fotos-linha">{r.fotos.map((c) => <button key={c} onClick={() => setFoto(urlFotoRegisto(c))} title={momentoFoto(c)}><img src={urlFotoRegisto(c)} alt={'Fotografia ' + momentoFoto(c)} loading="lazy" /></button>)}</div>}
                  </td>
                  <td><button className="btn peq" onClick={() => setAberto({ registo: r })}>Editar</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {lista && !filtrada.length && <p className="mudo" style={{ padding: 16 }}>Sem registos com estes filtros.</p>}
      </div>
      {foto && <button className="foto-grande" onClick={() => setFoto(null)} aria-label="Fechar fotografia"><img src={foto} alt="" /></button>}
      {aberto && <EditorRegisto registo={aberto.registo || null} aoFechar={(mudou) => { setAberto(null); if (mudou) setVersao(versao + 1); }} />}
    </>
  );
}

// horas de cada trabalhador no mês, com as ausências, para os salários
function HorasPorPessoa() {
  const ref = useReferencias();
  const hoje = hojeLisboa();
  const [mes, setMes] = useState(isoDia(hoje).slice(0, 7));
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const ini = mes + '-01';
  const fim = isoDia(somaDias(new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 1)), -1));

  useEffect(() => {
    setDados(null);
    todas(() => supabase.from('mnt_registos').select('id, data, jardim_id, equipa_id, mnt_registo_pessoas(pessoa_id, nome_livre, horas)').gte('data', ini).lte('data', fim).order('data').order('id'))
      .then(setDados).catch((e) => setErro(mensagemErro(e)));
  }, [mes]);

  const dias = useMemo(() => { const l = []; for (let d = deLocal(ini); isoDia(d) <= fim; d = somaDias(d, 1)) l.push(isoDia(d)); return l; }, [ini, fim]);
  const uteis = dias.filter((d) => diaSemana(deLocal(d)) < 5 && !ref.feriadoNacionalSet.has(d));

  const linhas = useMemo(() => {
    if (!dados) return [];
    const m = new Map();
    const de = (k, nome, p) => { if (!m.has(k)) m.set(k, { k, nome, p, horas: 0, porDia: {}, visitas: 0, aus: {} }); return m.get(k); };
    for (const p of ref.pessoas) if (p.ativa) de(p.id, p.nome, p);
    for (const r of dados) for (const x of r.mnt_registo_pessoas || []) {
      const l = x.pessoa_id ? de(x.pessoa_id, ref.pessoa[x.pessoa_id]?.nome || '?', ref.pessoa[x.pessoa_id]) : de('livre:' + x.nome_livre, x.nome_livre + ' (escrito à mão)', null);
      l.horas += Number(x.horas);
      l.porDia[r.data] = (l.porDia[r.data] || 0) + Number(x.horas);
      l.visitas += 1;
    }
    for (const a of ref.ausencias) {
      const l = m.get(a.pessoa_id);
      if (!l) continue;
      for (const d of uteis) if (a.de <= d && d <= a.ate) l.aus[a.tipo] = (l.aus[a.tipo] || 0) + 1;
    }
    return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
  }, [dados, ref.pessoas, ref.ausencias, mes]);

  const ausTexto = (l) => Object.entries(l.aus).map(([t, n]) => `${TIPOS_AUSENCIA[t] || t} ${n} dia${n > 1 ? 's' : ''}`).join(', ');

  function exportar() {
    const cab = ['Pessoa', 'Equipa', 'Horas no mês', 'Dias com trabalho', 'Visitas', ...Object.values(TIPOS_AUSENCIA).map((t) => t + ' (dias úteis)'), ...dias.map((d) => d.slice(8) + '/' + d.slice(5, 7))];
    const out = [cab];
    for (const l of linhas) {
      out.push([l.nome, ref.equipa[l.p?.equipa_id]?.nome || '', fmt(l.horas), Object.keys(l.porDia).length, l.visitas,
        ...Object.keys(TIPOS_AUSENCIA).map((t) => l.aus[t] || ''), ...dias.map((d) => (l.porDia[d] ? fmt(l.porDia[d]) : ''))]);
    }
    descarregarCSV(out, `horas_por_pessoa_${mes}.csv`);
  }

  const [a, m] = mes.split('-').map(Number);
  const andar = (n) => { const d = new Date(Date.UTC(a, m - 1 + n, 1)); setMes(d.toISOString().slice(0, 7)); };
  return (
    <>
      <div className="topo">
        <div><div className="sobre">{uteis.length} dias úteis · para os salários</div><h1>Horas por pessoa · {MESES[m - 1]} {a}</h1></div>
        <div className="acoes">
          <button className="btn" onClick={() => andar(-1)} aria-label="Mês anterior">‹</button>
          <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} style={campo} aria-label="Mês" />
          <button className="btn" onClick={() => andar(1)} aria-label="Mês seguinte">›</button>
          <button className="btn prim" onClick={exportar} disabled={!dados}>Exportar para Excel (CSV)</button>
        </div>
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      {!dados ? <p className="mudo">A carregar…</p> : (
        <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="t">
            <thead><tr><th>Pessoa</th><th>Equipa</th><th>Horas no mês</th><th>Dias com trabalho</th><th>Ausências (dias úteis)</th><th>Dias úteis sem registo nem ausência</th></tr></thead>
            <tbody>
              {linhas.map((l) => {
                const ausentes = Object.values(l.aus).reduce((s, n) => s + n, 0);
                const semNada = l.p ? uteis.filter((d) => d <= isoDia(hoje) && !l.porDia[d] && !ref.ausencias.some((x) => x.pessoa_id === l.k && x.de <= d && d <= x.ate)).length : null;
                return (
                  <tr key={l.k}>
                    <td><strong>{l.nome}</strong></td>
                    <td>{ref.equipa[l.p?.equipa_id]?.nome || '—'}</td>
                    <td><strong>{fmt(l.horas)} h</strong></td>
                    <td>{Object.keys(l.porDia).length} <span className="mudo">· {l.visitas} visitas</span></td>
                    <td>{ausentes ? ausTexto(l) : '—'}</td>
                    <td>{semNada == null ? '—' : semNada ? <span style={{ color: 'var(--aviso)', fontWeight: 600 }}>{semNada}</span> : '0'}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><th>Total</th><th /><th>{fmt(linhas.reduce((s, l) => s + l.horas, 0))} h</th><th colSpan={3} /></tr></tfoot>
          </table>
        </div>
      )}
      <p className="mudo" style={{ fontSize: 13 }}>Horas tiradas dos registos das visitas. O ficheiro para Excel traz também as horas de cada dia do mês. “Dias úteis sem registo nem ausência” mostra dias até hoje em que a pessoa não aparece em nenhum registo nem tem férias ou falta marcada — vale a pena confirmar.</p>
    </>
  );
}
