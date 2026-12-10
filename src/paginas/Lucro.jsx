import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, somaDias, deLocal, dataCurta } from '../lib/datas.js';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const SEPARADORES = [['lucro', 'Lucro'], ['avencas', 'Avenças'], ['custos', 'Custo por hora'], ['contratos', 'Contratos']];
const eur = (n) => (n == null ? '—' : n.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €');
const eur0 = (n) => (n == null ? '—' : Math.round(n).toLocaleString('pt-PT') + ' €');
const num = (s) => { const n = Number(String(s).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };

export default function Lucro() {
  const [sep, setSep] = useState('lucro');
  return (
    <>
      <div className="topo">
        <div><div className="sobre">Só direção e escritório</div><h1>Avenças, custos e lucro</h1></div>
        <div className="segmentos" role="tablist" aria-label="Separador">
          {SEPARADORES.map(([k, t]) => <button key={k} role="tab" aria-selected={sep === k} className={sep === k ? 'on' : ''} onClick={() => setSep(k)}>{t}</button>)}
        </div>
      </div>
      {sep === 'lucro' && <SepLucro />}
      {sep === 'avencas' && <SepAvencas />}
      {sep === 'custos' && <SepCustos />}
      {sep === 'contratos' && <SepContratos />}
    </>
  );
}

// ---------------- lucro ----------------

function SepLucro() {
  const ref = useReferencias();
  const hoje = hojeLisboa();
  const [ano, setAno] = useState(Math.max(2027, hoje.getUTCFullYear()));
  const [dados, setDados] = useState(null);
  const [avencas, setAvencas] = useState([]);
  const [erro, setErro] = useState(null);
  const [ordem, setOrdem] = useState('lucro');
  const [equipa, setEquipa] = useState('');
  const [abertos, setAbertos] = useState(new Set());

  useEffect(() => {
    setDados(null);
    Promise.all([supabase.rpc('mnt_lucro', { p_ano: ano }), supabase.from('mnt_avencas').select('*')]).then(([l, a]) => {
      if (l.error || a.error) { setErro(mensagemErro(l.error || a.error)); return; }
      setDados(l.data);
      setAvencas(a.data);
    });
  }, [ano]);

  const linhas = useMemo(() => {
    if (!dados) return [];
    const porJardim = {};
    for (const x of dados) {
      const j = (porJardim[x.jardim_id] ||= { jardim_id: x.jardim_id, meses: {}, horas: 0, custo: 0, faturado: 0, tipo: x.tipo });
      j.meses[x.mes] = { horas: +x.horas, custo: +x.custo, faturado: +x.faturado, lucro: +x.faturado - +x.custo };
      j.horas += +x.horas; j.custo += +x.custo; j.faturado += +x.faturado;
    }
    const atual = (jid) => avencas.filter((a) => a.jardim_id === jid && !a.ate).sort((a, b) => (a.desde < b.desde ? 1 : -1))[0];
    const lista = Object.values(porJardim).map((j) => {
      const jd = ref.jardim[j.jardim_id];
      const av = atual(j.jardim_id);
      return { ...j, nome: jd?.nome || '?', cliente_id: jd?.cliente_id, equipa_id: jd?.equipa_habitual_id, avenca: av ? +av.valor_mensal : null, ideais: av?.horas_ideais ? +av.horas_ideais : null, lucro: j.faturado - j.custo, nMeses: Object.keys(j.meses).length };
    }).filter((j) => !equipa || j.equipa_id === equipa);
    // agrupar por cliente quando o cliente tem mais de um jardim
    const grupos = {};
    for (const j of lista) (grupos[j.cliente_id || j.jardim_id] ||= []).push(j);
    const out = [];
    for (const [cid, js] of Object.entries(grupos)) {
      if (js.length === 1) { out.push({ ...js[0], chave: js[0].jardim_id }); continue; }
      const soma = { chave: 'c' + cid, grupo: true, nome: ref.cliente[cid]?.nome || 'Cliente', filhos: js, meses: {}, horas: 0, custo: 0, faturado: 0, avenca: 0, ideais: 0, equipa_id: js[0].equipa_id };
      for (const j of js) {
        soma.horas += j.horas; soma.custo += j.custo; soma.faturado += j.faturado; soma.avenca += j.avenca || 0; soma.ideais += j.ideais || 0;
        for (const [m, v] of Object.entries(j.meses)) {
          const s = (soma.meses[m] ||= { horas: 0, custo: 0, faturado: 0, lucro: 0 });
          s.horas += v.horas; s.custo += v.custo; s.faturado += v.faturado; s.lucro += v.lucro;
        }
      }
      soma.lucro = soma.faturado - soma.custo;
      soma.nMeses = Math.max(...js.map((j) => j.nMeses));
      out.push(soma);
    }
    const ord = { lucro: (a, b) => a.lucro - b.lucro, pct: (a, b) => (a.faturado ? a.lucro / a.faturado : -9) - (b.faturado ? b.lucro / b.faturado : -9), nome: (a, b) => a.nome.localeCompare(b.nome) }[ordem];
    return out.sort(ord);
  }, [dados, avencas, ordem, equipa, ref]);

  const meses = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => linhas.some((l) => l.meses[m]));
  const tot = linhas.reduce((s, l) => ({ f: s.f + l.faturado, c: s.c + l.custo, h: s.h + l.horas }), { f: 0, c: 0, h: 0 });
  const prejuizo = linhas.filter((l) => l.lucro < 0).length;

  function exportar() {
    const cab = ['Cliente / jardim', 'Equipa', 'Avença (s/ IVA)', ...meses.flatMap((m) => [`${MESES[m - 1]} horas`, `${MESES[m - 1]} custo`, `${MESES[m - 1]} lucro`]), 'Horas', 'Faturado', 'Custo', 'Lucro', '% lucro'];
    const fmt = (n) => (n == null ? '' : String(Math.round(n * 100) / 100).replace('.', ','));
    const rows = [];
    for (const l of linhas) for (const x of l.grupo ? [l, ...l.filhos] : [l]) {
      rows.push([(x !== l ? '   ' : '') + x.nome, ref.equipa[x.equipa_id]?.nome || '', fmt(x.avenca), ...meses.flatMap((m) => [fmt(x.meses[m]?.horas), fmt(x.meses[m]?.custo), fmt(x.meses[m]?.lucro)]), fmt(x.horas), fmt(x.faturado), fmt(x.custo), fmt(x.lucro), x.faturado ? fmt((x.lucro / x.faturado) * 100) : '']);
    }
    const csv = '﻿' + [cab, ...rows].map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `lucro_${ano}.csv`;
    a.click();
  }

  const corLucro = (v) => (v < 0 ? 'var(--erro)' : 'var(--texto)');
  const Linha = ({ l, filho }) => (
    <tr className={l.grupo ? 'clicavel' : ''} onClick={l.grupo ? () => { const n = new Set(abertos); n.has(l.chave) ? n.delete(l.chave) : n.add(l.chave); setAbertos(n); } : undefined} style={filho ? { background: '#FBFCF8' } : undefined}>
      <th scope="row" style={{ fontWeight: l.grupo || !filho ? 600 : 400, paddingLeft: filho ? 28 : 12, whiteSpace: 'nowrap' }}>
        {l.grupo ? (abertos.has(l.chave) ? '▾ ' : '▸ ') : ''}{l.nome}{l.grupo ? <span className="mudo"> · {l.filhos.length} jardins</span> : ''}{l.tipo === 'contrato' ? <span className="pilula" style={{ marginLeft: 6 }}>contrato</span> : null}
      </th>
      <td className="mudo">{ref.equipa[l.equipa_id]?.nome || ''}</td>
      <td className="n">{l.avenca ? eur(l.avenca) : <span className="pilula aviso">sem avença</span>}</td>
      {meses.map((m) => {
        const v = l.meses[m];
        return <td key={m} className="n" style={{ color: v ? corLucro(v.lucro) : undefined }} title={v ? `${v.horas.toLocaleString('pt-PT')} h · custo ${eur(v.custo)} · faturado ${eur(v.faturado)}` : ''}>{v ? eur0(v.lucro) : ''}</td>;
      })}
      <td className="n" title={l.ideais ? `ideal: ${l.ideais * l.nMeses} h` : ''}>{l.horas.toLocaleString('pt-PT')}{l.ideais ? <span className="mudo"> / {(l.ideais * l.nMeses).toLocaleString('pt-PT')}</span> : ''}</td>
      <td className="n">{eur0(l.faturado)}</td>
      <td className="n">{eur0(l.custo)}</td>
      <td className="n" style={{ fontWeight: 700, color: corLucro(l.lucro) }}>{eur0(l.lucro)}</td>
      <td className="n" style={{ color: corLucro(l.lucro) }}>{l.faturado ? Math.round((l.lucro / l.faturado) * 100) + '%' : '—'}</td>
    </tr>
  );

  return (
    <>
      <div className="acoes">
        <select className="btn" value={ano} onChange={(e) => setAno(+e.target.value)} aria-label="Ano">{[2027, 2028].map((a) => <option key={a}>{a}</option>)}</select>
        <select className="btn" value={equipa} onChange={(e) => setEquipa(e.target.value)} aria-label="Equipa"><option value="">Todas as equipas</option>{ref.equipas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</select>
        <select className="btn" value={ordem} onChange={(e) => setOrdem(e.target.value)} aria-label="Ordenar"><option value="lucro">Menos lucro primeiro</option><option value="pct">Menor % de lucro primeiro</option><option value="nome">Nome</option></select>
        <button className="btn" onClick={exportar} disabled={!linhas.length}>Exportar para Excel (CSV)</button>
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      {!dados ? <p className="mudo">A calcular…</p> : !meses.length ? (
        <div className="cartao"><p style={{ margin: 0 }}>Ainda não há meses de {ano} para mostrar. O cálculo começa no primeiro dia do ano, com as avenças em vigor e as horas registadas pelas equipas.</p></div>
      ) : (
        <>
          <div className="kpis">
            <div className="cartao"><div className="mudo">Faturado</div><div className="kv">{eur0(tot.f)}</div></div>
            <div className="cartao"><div className="mudo">Custo das horas</div><div className="kv">{eur0(tot.c)}</div></div>
            <div className="cartao"><div className="mudo">Lucro</div><div className="kv" style={{ color: corLucro(tot.f - tot.c) }}>{eur0(tot.f - tot.c)}</div></div>
            <div className="cartao"><div className="mudo">Margem</div><div className="kv">{tot.f ? Math.round(((tot.f - tot.c) / tot.f) * 100) + '%' : '—'}</div></div>
            <div className="cartao"><div className="mudo">Com prejuízo</div><div className="kv" style={{ color: prejuizo ? 'var(--erro)' : undefined }}>{prejuizo}</div></div>
          </div>
          <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="t tn">
              <thead><tr><th>Cliente / jardim</th><th>Equipa</th><th className="n">Avença</th>{meses.map((m) => <th key={m} className="n">{MESES[m - 1]}</th>)}<th className="n">Horas</th><th className="n">Faturado</th><th className="n">Custo</th><th className="n">Lucro</th><th className="n">%</th></tr></thead>
              <tbody>
                {linhas.map((l) => (
                  <React.Fragment key={l.chave}>
                    <Linha l={l} />
                    {l.grupo && abertos.has(l.chave) && l.filhos.map((f) => <Linha key={f.jardim_id} l={f} filho />)}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Lucro do mês = avença sem IVA − horas registadas × custo por hora da equipa. Contratos (Templo, OGC, Monview): faturado e custo de pessoal do mês, no separador Contratos. Passa o rato por cima de um mês para ver horas, custo e faturado.</p>
        </>
      )}
    </>
  );
}

// ---------------- avenças ----------------

function SepAvencas() {
  const ref = useReferencias();
  const [avencas, setAvencas] = useState(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null); // {jardim, valor, horas, desde, notas}
  const [msg, setMsg] = useState(null);

  const carregar = useCallback(() => supabase.from('mnt_avencas').select('*').order('desde').then(({ data }) => setAvencas(data || [])), []);
  useEffect(() => { carregar(); }, [carregar]);

  if (!avencas) return <p className="mudo">A carregar…</p>;
  const atual = (jid) => avencas.filter((a) => a.jardim_id === jid && !a.ate).sort((a, b) => (a.desde < b.desde ? 1 : -1))[0];
  const hist = (jid) => avencas.filter((a) => a.jardim_id === jid);
  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const jardins = ref.jardins.filter((j) => j.ativo && (!q || norm(j.nome).includes(norm(q)) || norm(ref.cliente[j.cliente_id]?.nome).includes(norm(q))));
  const total = ref.jardins.reduce((s, j) => s + (+atual(j.id)?.valor_mensal || 0), 0);
  const sem = ref.jardins.filter((j) => j.ativo && !atual(j.id)).length;

  async function guardar() {
    setMsg(null);
    const v = num(edit.valor);
    if (v == null || v < 0) { setMsg({ erro: 'Valor inválido.' }); return; }
    if (!edit.desde) { setMsg({ erro: 'Indica a data a partir da qual vale.' }); return; }
    const ant = atual(edit.jardim.id);
    try {
      if (edit.linha) {
        const { error } = await supabase.from('mnt_avencas').update({ valor_mensal: v, horas_ideais: num(edit.horas), desde: edit.desde, notas: edit.notas || null }).eq('id', edit.linha);
        if (error) throw error;
      } else if (ant && ant.desde === edit.desde) {
        const { error } = await supabase.from('mnt_avencas').update({ valor_mensal: v, horas_ideais: num(edit.horas), notas: edit.notas || null }).eq('id', ant.id);
        if (error) throw error;
      } else {
        if (ant) {
          if (edit.desde <= ant.desde) throw new Error('A nova avença tem de começar depois de ' + dataCurta(deLocal(ant.desde)) + '.');
          const { error } = await supabase.from('mnt_avencas').update({ ate: isoDia(somaDias(deLocal(edit.desde), -1)) }).eq('id', ant.id);
          if (error) throw error;
        }
        const { error } = await supabase.from('mnt_avencas').insert({ jardim_id: edit.jardim.id, valor_mensal: v, horas_ideais: num(edit.horas), desde: edit.desde, notas: edit.notas || null });
        if (error) throw error;
      }
      if (edit.tipo !== edit.jardim.tipo_custo) {
        const { error } = await supabase.from('mnt_jardins').update({ tipo_custo: edit.tipo }).eq('id', edit.jardim.id);
        if (error) throw error;
        await ref.recarregar();
      }
      setEdit(null);
      setMsg({ ok: `Avença de ${edit.jardim.nome} guardada.` });
      carregar();
    } catch (e) { setMsg({ erro: mensagemErro(e) }); }
  }

  async function apagarLinha(a, jardim) {
    if (!window.confirm(`Apagar a avença de ${eur(+a.valor_mensal)} em vigor desde ${a.desde}${a.ate ? ' até ' + a.ate : ''}?`)) return;
    setMsg(null);
    try {
      const { error } = await supabase.from('mnt_avencas').delete().eq('id', a.id);
      if (error) throw error;
      if (!a.ate) {
        // a anterior volta a ficar em vigor
        const prev = avencas.filter((x) => x.jardim_id === a.jardim_id && x.id !== a.id).sort((x, y) => (x.desde < y.desde ? 1 : -1))[0];
        if (prev && prev.ate) { const r = await supabase.from('mnt_avencas').update({ ate: null }).eq('id', prev.id); if (r.error) throw r.error; }
      }
      setEdit(null);
      setMsg({ ok: `Avença de ${jardim.nome} apagada.` });
      carregar();
    } catch (e) { setMsg({ erro: mensagemErro(e) }); }
  }

  return (
    <>
      <div className="acoes">
        <input className="btn" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar jardim ou cliente…" aria-label="Procurar" style={{ minWidth: 260, fontWeight: 400 }} />
        <span className="mudo">Total mensal em vigor: <strong>{eur(total)}</strong> sem IVA · {sem} jardins sem avença</span>
      </div>
      {msg?.ok && <div className="ok-caixa">{msg.ok}</div>}
      {msg?.erro && <div className="erro-caixa">{msg.erro}</div>}
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Jardim</th><th>Cliente</th><th>Equipa</th><th className="n">Avença/mês (s/ IVA)</th><th className="n">Horas ideais/mês</th><th>Desde</th><th></th></tr></thead>
          <tbody>
            {jardins.map((j) => {
              const a = atual(j.id);
              const h = hist(j.id);
              return (
                <tr key={j.id}>
                  <td style={{ fontWeight: 600 }}>{j.nome}{j.tipo_custo === 'contrato' && <span className="pilula" style={{ marginLeft: 6 }}>contrato</span>}</td>
                  <td className="mudo">{ref.cliente[j.cliente_id]?.nome !== j.nome ? ref.cliente[j.cliente_id]?.nome : ''}</td>
                  <td className="mudo">{ref.equipa[j.equipa_habitual_id]?.nome || ''}</td>
                  <td className="n">{a ? eur(+a.valor_mensal) : <span className="pilula aviso">sem avença</span>}</td>
                  <td className="n">{a?.horas_ideais ? (+a.horas_ideais).toLocaleString('pt-PT') : ''}</td>
                  <td className="mudo" title={h.length > 1 ? h.map((x) => `${x.desde}: ${eur(+x.valor_mensal)}`).join('\n') : ''}>{a ? dataCurta(deLocal(a.desde)) + ' ' + a.desde.slice(0, 4) : ''}{h.length > 1 ? ` · ${h.length - 1} anterior(es)` : ''}</td>
                  <td><button className="btn peq" onClick={() => setEdit({ jardim: j, valor: a ? String(a.valor_mensal).replace('.', ',') : '', horas: a?.horas_ideais ? String(a.horas_ideais).replace('.', ',') : '', desde: a ? a.desde : '2027-01-01', notas: a?.notas || '', tipo: j.tipo_custo })}>{a ? 'Alterar' : 'Definir'}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && (
        <div className="veu" style={{ alignItems: 'center' }}>
          <div className="janela peq" role="dialog" aria-modal="true">
            <h2>Avença · {edit.jardim.nome}</h2>
            <div className="linha2">
              <div className="campo"><label className="etq" htmlFor="av">Valor/mês sem IVA (€)</label><input id="av" inputMode="decimal" value={edit.valor} onChange={(e) => setEdit({ ...edit, valor: e.target.value })} /></div>
              <div className="campo"><label className="etq" htmlFor="ah">Horas ideais/mês</label><input id="ah" inputMode="decimal" value={edit.horas} onChange={(e) => setEdit({ ...edit, horas: e.target.value })} /></div>
            </div>
            <div className="campo"><label className="etq" htmlFor="ad">Em vigor a partir de</label><input id="ad" type="date" value={edit.desde} onChange={(e) => setEdit({ ...edit, desde: e.target.value })} /><span className="mudo">Uma data diferente da atual guarda o valor anterior no histórico (aumentos).</span></div>
            <div className="campo"><label className="etq" htmlFor="at">Como se calcula o custo</label>
              <select id="at" value={edit.tipo} onChange={(e) => setEdit({ ...edit, tipo: e.target.value })}><option value="horas">Horas registadas × custo por hora</option><option value="contrato">Contrato: custo de pessoal mensal</option></select></div>
            <div className="campo"><label className="etq" htmlFor="an">Notas</label><input id="an" value={edit.notas} onChange={(e) => setEdit({ ...edit, notas: e.target.value })} /></div>
            {hist(edit.jardim.id).length > 0 && (
              <div className="campo">
                <span className="etq">Histórico</span>
                {hist(edit.jardim.id).sort((x, y) => (x.desde < y.desde ? 1 : -1)).map((a) => (
                  <div key={a.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 8px', borderRadius: 8, background: edit.linha === a.id ? 'var(--erva)' : '#F7F8F3' }}>
                    <span style={{ flex: 1, fontSize: 14 }}>{eur(+a.valor_mensal)} · desde {a.desde}{a.ate ? ` até ${a.ate}` : ' · em vigor'}</span>
                    <button className="btn peq" onClick={() => setEdit({ ...edit, linha: a.id, valor: String(a.valor_mensal).replace('.', ','), horas: a.horas_ideais ? String(a.horas_ideais).replace('.', ',') : '', desde: a.desde, notas: a.notas || '' })}>Editar</button>
                    <button className="btn peq perigo" onClick={() => apagarLinha(a, edit.jardim)}>Apagar</button>
                  </div>
                ))}
                <span className="mudo">{edit.linha ? 'Estás a corrigir uma linha do histórico. Guardar altera essa linha.' : 'Guardar com uma data nova cria um período novo (aumento).'}</span>
              </div>
            )}
            {msg?.erro && <div className="erro-caixa">{msg.erro}</div>}
            <div className="acoes" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => { setEdit(null); setMsg(null); }}>Cancelar</button>
              <button className="btn prim" onClick={guardar}>Guardar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------- custo por hora ----------------

function SepCustos() {
  const ref = useReferencias();
  const [lista, setLista] = useState(null);
  const [novo, setNovo] = useState({});
  const [msg, setMsg] = useState(null);
  const carregar = useCallback(() => supabase.from('mnt_custo_hora').select('*').order('desde', { ascending: false }).then(({ data }) => setLista(data || [])), []);
  useEffect(() => { carregar(); }, [carregar]);
  if (!lista) return <p className="mudo">A carregar…</p>;

  async function apagarCusto(x, e) {
    if (!window.confirm(`Apagar o custo de ${eur(+x.valor)}/h da equipa ${e.nome}, em vigor desde ${x.desde}?`)) return;
    const { error } = await supabase.from('mnt_custo_hora').delete().eq('id', x.id);
    if (error) { setMsg({ erro: mensagemErro(error) }); return; }
    setMsg({ ok: 'Custo por hora apagado.' });
    carregar();
  }

  async function guardar(e) {
    setMsg(null);
    const n = novo[e.id] || {};
    const v = num(n.valor);
    if (v == null || !n.desde) { setMsg({ erro: 'Indica o valor e a data.' }); return; }
    const { error } = n.linha
      ? await supabase.from('mnt_custo_hora').update({ valor: v, desde: n.desde }).eq('id', n.linha)
      : await supabase.from('mnt_custo_hora').upsert({ equipa_id: e.id, valor: v, desde: n.desde }, { onConflict: 'equipa_id,desde' });
    if (error) { setMsg({ erro: mensagemErro(error) }); return; }
    setNovo({ ...novo, [e.id]: {} });
    setMsg({ ok: `Custo por hora da equipa ${e.nome} guardado.` });
    carregar();
  }

  return (
    <>
      <p className="mudo" style={{ margin: 0 }}>Custo de uma hora de trabalho, usado em cada registo conforme a equipa e a data. Um valor novo vale a partir da data indicada; os meses anteriores mantêm o valor antigo.</p>
      {msg?.ok && <div className="ok-caixa">{msg.ok}</div>}
      {msg?.erro && <div className="erro-caixa">{msg.erro}</div>}
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Equipa</th><th className="n">Custo/hora atual</th><th>Desde</th><th>Valores (editar ou apagar)</th><th>Novo valor ou correção</th></tr></thead>
          <tbody>
            {ref.equipas.map((e) => {
              const h = lista.filter((x) => x.equipa_id === e.id);
              const a = h[0];
              const n = novo[e.id] || {};
              return (
                <tr key={e.id}>
                  <td style={{ fontWeight: 600 }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: e.cor, marginRight: 6 }} />{e.nome}</td>
                  <td className="n">{a ? eur(+a.valor) : <span className="pilula aviso">{['Castanha', 'Templo'].includes(e.nome) ? 'contrato' : 'por definir'}</span>}</td>
                  <td className="mudo">{a ? a.desde : ''}</td>
                  <td>
                    {h.map((x) => (
                      <div key={x.id} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                        <span className="mudo" style={{ fontSize: 13, minWidth: 150 }}>{eur(+x.valor)} desde {x.desde}</span>
                        <button className="btn peq" onClick={() => setNovo({ ...novo, [e.id]: { linha: x.id, valor: String(x.valor).replace('.', ','), desde: x.desde } })}>Editar</button>
                        <button className="btn peq perigo" onClick={() => apagarCusto(x, e)}>Apagar</button>
                      </div>
                    ))}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input value={n.valor || ''} onChange={(ev) => setNovo({ ...novo, [e.id]: { ...n, valor: ev.target.value } })} placeholder="€/h" inputMode="decimal" aria-label={'Novo custo por hora da equipa ' + e.nome} style={{ width: 80, minHeight: 36, border: '1px solid var(--borda)', borderRadius: 8, padding: '0 8px' }} />
                      <input type="date" value={n.desde || ''} onChange={(ev) => setNovo({ ...novo, [e.id]: { ...n, desde: ev.target.value } })} aria-label="A partir de" style={{ minHeight: 36, border: '1px solid var(--borda)', borderRadius: 8, padding: '0 8px' }} />
                      <button className="btn peq" onClick={() => guardar(e)}>{n.linha ? 'Corrigir' : 'Guardar'}</button>
                      {n.linha && <button className="btn peq" onClick={() => setNovo({ ...novo, [e.id]: {} })}>Cancelar</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---------------- contratos ----------------

function SepContratos() {
  const ref = useReferencias();
  const [ano, setAno] = useState(2027);
  const [linhas, setLinhas] = useState(null);
  const [msg, setMsg] = useState(null);
  const contratos = ref.jardins.filter((j) => j.tipo_custo === 'contrato');
  const carregar = useCallback(() => supabase.from('mnt_contrato_mes').select('*').gte('mes', `${ano}-01-01`).lte('mes', `${ano}-12-01`).then(({ data }) => setLinhas(data || [])), [ano]);
  useEffect(() => { carregar(); }, [carregar]);
  if (!linhas) return <p className="mudo">A carregar…</p>;

  async function gravar(jid, m, campo, valor) {
    setMsg(null);
    const mes = `${ano}-${String(m).padStart(2, '0')}-01`;
    const ex = linhas.find((l) => l.jardim_id === jid && l.mes === mes) || {};
    const v = valor.trim() === '' ? null : num(valor);
    if (valor.trim() !== '' && v == null) { setMsg({ erro: 'Valor inválido.' }); return; }
    if ((ex[campo] ?? null) === v) return;
    const { error } = await supabase.from('mnt_contrato_mes').upsert({ jardim_id: jid, mes, faturado: ex.faturado ?? null, custo_pessoal: ex.custo_pessoal ?? null, [campo]: v }, { onConflict: 'jardim_id,mes' });
    if (error) { setMsg({ erro: mensagemErro(error) }); return; }
    carregar();
  }

  return (
    <>
      <div className="acoes">
        <select className="btn" value={ano} onChange={(e) => setAno(+e.target.value)} aria-label="Ano">{[2027, 2028].map((a) => <option key={a}>{a}</option>)}</select>
        <span className="mudo">Custo de pessoal de cada mês (ficheiros de custos de pessoal). Faturado vazio = usa a avença do contrato. Valores sem IVA.</span>
      </div>
      {msg?.erro && <div className="erro-caixa">{msg.erro}</div>}
      {contratos.map((j) => (
        <section key={j.id} className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
          <div style={{ padding: '12px 14px' }}><h2>{j.nome}</h2></div>
          <table className="t tn">
            <thead><tr><th></th>{MESES.map((m) => <th key={m} className="n">{m}</th>)}</tr></thead>
            <tbody>
              {[['faturado', 'Faturado'], ['custo_pessoal', 'Custo de pessoal']].map(([campo, t]) => (
                <tr key={campo}>
                  <th scope="row">{t}</th>
                  {MESES.map((_, i) => {
                    const mes = `${ano}-${String(i + 1).padStart(2, '0')}-01`;
                    const l = linhas.find((x) => x.jardim_id === j.id && x.mes === mes);
                    const v = l?.[campo];
                    return (
                      <td key={mes} className="n">
                        <input key={mes + (v ?? '')} defaultValue={v != null ? String(v).replace('.', ',') : ''} inputMode="decimal" aria-label={`${t} ${MESES[i]} ${j.nome}`}
                          onBlur={(e) => gravar(j.id, i + 1, campo, e.target.value)}
                          style={{ width: 84, minHeight: 34, border: '1px solid var(--linha)', borderRadius: 6, padding: '0 6px', textAlign: 'right' }} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
