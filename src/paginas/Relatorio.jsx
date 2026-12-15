import React, { useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { deLocal, dataLonga, somaDias, isoDia, hojeLisboa } from '../lib/datas.js';
import { urlFotoRegisto, momentoFoto } from '../lib/fotosRegisto.js';
import { urlFoto } from '../lib/indicacoes.js';
import { NOTAS, mediaNotas } from '../componentes/Avaliacao.jsx';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const fmt = (n) => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 1 });

// relatório mensal de um jardim para o cliente (imprimir ou guardar em PDF)
export default function Relatorio({ jardimId, mes: mesRota }) {
  const ref = useReferencias();
  const j = ref.jardim[jardimId];
  const mesPorDefeito = isoDia(somaDias(deLocal(isoDia(hojeLisboa()).slice(0, 8) + '01'), -1)).slice(0, 7); // mês passado
  const mes = /^\d{4}-\d{2}$/.test(mesRota || '') ? mesRota : mesPorDefeito;
  const [a, m] = mes.split('-').map(Number);
  const ini = mes + '-01';
  const fim = isoDia(somaDias(new Date(Date.UTC(a, m, 1)), -1));
  const [d, setD] = useState(null);
  const [erro, setErro] = useState(null);
  const [op, setOp] = useState({ horas: true, pessoas: false, notas: false, fotos: true, avaliacao: false, maxFotos: 12 });
  const [semFoto, setSemFoto] = useState(() => new Set());

  useEffect(() => {
    setD(null);
    Promise.all([
      supabase.from('mnt_registos').select('*, mnt_registo_pessoas(*)').eq('jardim_id', jardimId).gte('data', ini).lte('data', fim).order('data'),
      supabase.from('mnt_indicacoes').select('*, mnt_indicacao_tarefas(*), mnt_indicacao_marcas(*)').eq('jardim_id', jardimId),
      supabase.from('mnt_avaliacoes').select('*').eq('jardim_id', jardimId).gte('data', ini).lte('data', fim).order('data'),
    ]).then(([r, i, av]) => {
      const e = [r, i].find((x) => x.error);
      if (e) { setErro(mensagemErro(e.error)); return; }
      setD({ registos: r.data, indicacoes: i.data, avaliacoes: av.data || [] });
    });
  }, [jardimId, mes]);

  const cumpridas = useMemo(() => {
    if (!d) return [];
    const out = [];
    const noMes = (t) => t && t.slice(0, 10) >= ini && t.slice(0, 10) <= fim;
    for (const i of d.indicacoes) {
      if (i.tipo === 'recorrente') {
        const ms = (i.mnt_indicacao_marcas || []).filter((x) => x.data >= ini && x.data <= fim);
        if (ms.length) out.push({ titulo: i.titulo, detalhe: `feita em ${new Set(ms.map((x) => x.data)).size} visitas` });
      } else if (i.estado === 'concluida' && noMes(i.concluida_em)) {
        out.push({ titulo: i.titulo, tarefas: (i.mnt_indicacao_tarefas || []).sort((x, y) => x.ordem - y.ordem).map((t) => t.texto), data: i.concluida_em.slice(0, 10) });
      } else {
        const ts = (i.mnt_indicacao_tarefas || []).filter((t) => noMes(t.feita_em));
        if (ts.length) out.push({ titulo: i.titulo, tarefas: ts.map((t) => t.texto), detalhe: 'em curso' });
      }
    }
    return out;
  }, [d]);

  if (!j) return <p className="mudo">Jardim não encontrado.</p>;
  const horas = (r) => (r.mnt_registo_pessoas || []).reduce((s, p) => s + Number(p.horas), 0);
  const total = d ? d.registos.reduce((s, r) => s + horas(r), 0) : 0;
  const trabalhos = d ? [...new Set(d.registos.flatMap((r) => r.trabalhos || []))] : [];
  const fotos = d ? d.registos.flatMap((r) => (r.fotos || []).map((c) => ({ c, url: urlFotoRegisto(c), data: r.data, momento: momentoFoto(c) })))
    .concat(op.avaliacao ? d.avaliacoes.flatMap((x) => (x.fotos || []).map((c) => ({ c, url: urlFoto(c), data: x.data, momento: 'avaliação' }))) : []) : [];
  const fotosVisiveis = fotos.filter((f) => !semFoto.has(f.c)).slice(0, op.maxFotos);
  const nome = (p) => p.nome_livre || ref.pessoa[p.pessoa_id]?.nome || '';
  const irMes = (n) => { const x = new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7); location.hash = `#/relatorio/${jardimId}/${x}`; };
  const cliente = ref.cliente[j.cliente_id]?.nome;

  return (
    <>
      <div className="topo nao-imprimir">
        <div><div className="sobre"><a href={'#/jardins/' + jardimId}>{j.nome}</a> › Relatório para o cliente</div><h1>Relatório mensal</h1></div>
        <div className="acoes">
          <button className="btn" onClick={() => irMes(-1)} aria-label="Mês anterior">‹</button>
          <input type="month" className="btn" value={mes} onChange={(e) => e.target.value && (location.hash = `#/relatorio/${jardimId}/${e.target.value}`)} aria-label="Mês" />
          <button className="btn" onClick={() => irMes(1)} aria-label="Mês seguinte">›</button>
          <button className="btn prim" onClick={() => window.print()} disabled={!d}>Imprimir / guardar PDF</button>
        </div>
      </div>
      <div className="cartao nao-imprimir rel-opcoes">
        <strong>Mostrar:</strong>
        {[['horas', 'horas'], ['pessoas', 'quem foi'], ['notas', 'notas das equipas'], ['fotos', 'fotografias'], ['avaliacao', 'avaliação do diretor']].map(([k, t]) => (
          <label key={k}><input type="checkbox" checked={op[k]} onChange={(e) => setOp({ ...op, [k]: e.target.checked })} /> {t}</label>
        ))}
        {op.fotos && <label>até <select value={op.maxFotos} onChange={(e) => setOp({ ...op, maxFotos: +e.target.value })}>{[6, 12, 24].map((n) => <option key={n}>{n}</option>)}</select> fotografias · clica numa para a tirar</label>}
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      {!d ? <p className="mudo">A preparar…</p> : (
        <article className="relatorio">
          <header className="rel-cab">
            <img src="./logo.svg" alt="We Garden" />
            <div>
              <div className="rel-sobre">Relatório de manutenção · {MESES[m - 1]} de {a}</div>
              <h1>{j.nome}</h1>
              {(cliente && cliente !== j.nome) || j.morada ? <div className="mudo">{[cliente !== j.nome ? cliente : null, j.morada].filter(Boolean).join(' · ')}</div> : null}
            </div>
          </header>
          <section className="rel-kpis">
            <div><b>{d.registos.length}</b><span>visitas</span></div>
            {op.horas && <div><b>{fmt(total)} h</b><span>de trabalho</span></div>}
            <div><b>{cumpridas.length}</b><span>indicações cumpridas</span></div>
            {op.fotos && <div><b>{fotos.length}</b><span>fotografias</span></div>}
          </section>
          {trabalhos.length > 0 && <section><h2>Trabalhos feitos no mês</h2><p>{trabalhos.join(' · ')}</p></section>}
          <section>
            <h2>Visitas</h2>
            {!d.registos.length ? <p className="mudo">Não há visitas registadas neste mês.</p> : (
              <table className="t tn rel-tabela">
                <thead><tr><th>Data</th>{op.horas && <th>Horas</th>}{op.pessoas && <th>Equipa</th>}<th>Trabalhos{op.notas ? ' e notas' : ''}</th></tr></thead>
                <tbody>{d.registos.map((r) => (
                  <tr key={r.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dataLonga(deLocal(r.data))}{r.hora_inicio ? <div className="mudo">{r.hora_inicio.slice(0, 5)}–{(r.hora_fim || '').slice(0, 5)}</div> : null}</td>
                    {op.horas && <td>{fmt(horas(r))} h</td>}
                    {op.pessoas && <td>{(r.mnt_registo_pessoas || []).map(nome).filter(Boolean).join(', ')}</td>}
                    <td>{(r.trabalhos || []).join(', ') || '—'}{op.notas && r.notas ? <div className="mudo">{r.notas}</div> : null}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </section>
          {cumpridas.length > 0 && (
            <section>
              <h2>Indicações cumpridas</h2>
              <ul className="rel-ind">{cumpridas.map((c, i) => <li key={i}><strong>{c.titulo}</strong>{c.detalhe ? <span className="mudo"> · {c.detalhe}</span> : null}{c.tarefas?.length ? <ul>{c.tarefas.map((t) => <li key={t}>✓ {t}</li>)}</ul> : null}</li>)}</ul>
            </section>
          )}
          {op.avaliacao && d.avaliacoes.length > 0 && (
            <section>
              <h2>Estado do jardim</h2>
              {d.avaliacoes.map((x) => (
                <div key={x.id} className="rel-aval">
                  <div className="mudo">Avaliação de {dataLonga(deLocal(x.data))} · média {mediaNotas(x) ? fmt(mediaNotas(x)) : '—'} em 5</div>
                  <div className="rel-notas">{NOTAS.filter(([k]) => x[k]).map(([k, t]) => <span key={k}>{t}: <b>{x[k]}</b></span>)}</div>
                  {x.observacoes && <p>{x.observacoes}</p>}
                </div>
              ))}
            </section>
          )}
          {op.fotos && fotosVisiveis.length > 0 && (
            <section className="rel-fotos-sec">
              <h2>Fotografias</h2>
              <div className="rel-fotos">{fotosVisiveis.map((f) => (
                <figure key={f.c} onClick={() => setSemFoto(new Set([...semFoto, f.c]))} title="Clica para tirar do relatório">
                  <img src={f.url} alt="" /><figcaption>{dataLonga(deLocal(f.data))}{f.momento ? ' · ' + f.momento : ''}</figcaption>
                </figure>
              ))}</div>
            </section>
          )}
          <footer className="rel-rodape">We Garden · wegarden.pt · relatório gerado a {new Date().toLocaleDateString('pt-PT')}</footer>
        </article>
      )}
    </>
  );
}
