import React, { useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, dataCurta, deLocal, somaDias } from '../lib/datas.js';
import { expandir } from '../lib/recorrencia.js';
import { TIPOS_AUSENCIA, diasUteis, pessoasDaVisita } from '../lib/ausencias.js';

const FILTROS = [['proximas', 'Atuais e próximas'], ['passadas', 'Passadas'], ['todas', 'Todas']];
const vazio = (hoje) => ({ id: null, pessoa: '', de: hoje, ate: hoje, tipo: 'ferias', notas: '' });

// quantas visitas planeadas contam com esta pessoa no período
async function visitasAfetadas(ref, pessoaId, de, ate) {
  const [it, ex] = await Promise.all([
    supabase.from('mnt_intervencoes').select('*').eq('ativa', true),
    supabase.from('mnt_excecoes').select('*').gte('data_original', isoDia(somaDias(deLocal(de), -21))).lte('data_original', isoDia(somaDias(deLocal(ate), 21))),
  ]);
  if (it.error || ex.error) return null;
  const vs = expandir(it.data, ex.data, ref.feriadoSet, deLocal(de), somaDias(deLocal(ate), 1));
  return vs.filter((v) => pessoasDaVisita(v, ref.pessoas).includes(pessoaId)).length;
}

export default function Ferias() {
  const ref = useReferencias();
  const hoje = isoDia(hojeLisboa());
  const [filtro, setFiltro] = useState('proximas');
  const [form, setForm] = useState(vazio(hoje));
  const [a, setA] = useState(false);
  const [msg, setMsg] = useState(null);
  const pessoas = ref.pessoas.filter((p) => p.ativa).sort((x, y) => x.nome.localeCompare(y.nome));
  const muda = (k, v) => setForm((f) => ({ ...f, [k]: v, ...(k === 'de' && f.ate < v ? { ate: v } : {}) }));

  const lista = ref.ausencias
    .filter((x) => (filtro === 'proximas' ? x.ate >= hoje : filtro === 'passadas' ? x.ate < hoje : true))
    .sort((x, y) => (filtro === 'passadas' ? (x.de < y.de ? 1 : -1) : (x.de < y.de ? -1 : 1)));

  async function guardar() {
    setMsg(null);
    const p = ref.pessoa[form.pessoa];
    if (!p) { setMsg({ erro: 'Escolhe o trabalhador.' }); return; }
    if (!form.de || !form.ate || form.ate < form.de) { setMsg({ erro: 'Confirma as datas: o fim não pode ser antes do início.' }); return; }
    setA(true);
    try {
      const campos = { pessoa_id: p.id, de: form.de, ate: form.ate, tipo: form.tipo, notas: form.notas.trim() || null };
      const r = form.id ? await supabase.from('mnt_ausencias').update(campos).eq('id', form.id) : await supabase.from('mnt_ausencias').insert(campos);
      if (r.error) throw r.error;
      await ref.recarregar();
      const n = await visitasAfetadas(ref, p.id, form.de, form.ate);
      setMsg({ ok: `${TIPOS_AUSENCIA[form.tipo]} de ${p.nome} guardadas.`, afetadas: n, ateFuturo: form.ate >= hoje });
      setForm(vazio(hoje));
    } catch (e) { setMsg({ erro: mensagemErro(e) }); }
    setA(false);
  }

  async function apagar(x) {
    if (!window.confirm(`Apagar a ausência de ${ref.pessoa[x.pessoa_id]?.nome} (${dataCurta(deLocal(x.de))} a ${dataCurta(deLocal(x.ate))})?`)) return;
    const { error } = await supabase.from('mnt_ausencias').delete().eq('id', x.id);
    if (error) { setMsg({ erro: mensagemErro(error) }); return; }
    await ref.recarregar();
    setMsg({ ok: 'Ausência apagada.' });
  }

  return (
    <>
      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2>{form.id ? 'Alterar ausência' : 'Marcar férias ou ausência'}</h2>
        <div className="ferias-form">
          <div className="campo">
            <label className="etq" htmlFor="fp">Trabalhador</label>
            <select id="fp" value={form.pessoa} onChange={(e) => muda('pessoa', e.target.value)}>
              <option value="">— escolher —</option>
              {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}{ref.equipa[p.equipa_id] ? ' · ' + ref.equipa[p.equipa_id].nome : ''}</option>)}
            </select>
          </div>
          <div className="campo"><label className="etq" htmlFor="fd">De</label><input id="fd" type="date" value={form.de} onChange={(e) => muda('de', e.target.value)} /></div>
          <div className="campo"><label className="etq" htmlFor="fa">Até (inclusive)</label><input id="fa" type="date" value={form.ate} min={form.de} onChange={(e) => muda('ate', e.target.value)} /></div>
          <div className="campo">
            <label className="etq" htmlFor="ft">Tipo</label>
            <select id="ft" value={form.tipo} onChange={(e) => muda('tipo', e.target.value)}>
              {Object.entries(TIPOS_AUSENCIA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </div>
          <div className="campo" style={{ gridColumn: '1 / -1' }}><label className="etq" htmlFor="fn">Notas</label><input id="fn" value={form.notas} onChange={(e) => muda('notas', e.target.value)} placeholder="Opcional" /></div>
        </div>
        <div className="acoes">
          <button className="btn prim" onClick={guardar} disabled={a}>{a ? 'A guardar…' : form.id ? 'Guardar alteração' : 'Guardar'}</button>
          {form.id && <button className="btn" onClick={() => setForm(vazio(hoje))}>Cancelar</button>}
          {form.de && form.ate >= form.de && (() => { const n = diasUteis(form.de, form.ate, ref.feriadoSet); return <span className="mudo">{n} {n === 1 ? 'dia útil' : 'dias úteis'}</span>; })()}
        </div>
      </section>
      {msg?.erro && <div className="erro-caixa" role="alert">{msg.erro}</div>}
      {msg?.ok && (
        <div className={msg.afetadas ? 'aviso-caixa' : 'ok-caixa'} role="status">
          {msg.ok}{' '}
          {msg.afetadas > 0 && msg.ateFuturo && <>Há <strong>{msg.afetadas} {msg.afetadas > 1 ? 'visitas planeadas' : 'visita planeada'}</strong> com esta pessoa nesse período. <a href="#/alertas">Ver nos Alertas e planear a substituição</a>.</>}
          {msg.afetadas === 0 && 'Não há visitas planeadas com esta pessoa nesse período.'}
        </div>
      )}

      <div className="segmentos" role="tablist" aria-label="Período" style={{ alignSelf: 'flex-start' }}>
        {FILTROS.map(([k, t]) => <button key={k} role="tab" aria-selected={filtro === k} className={filtro === k ? 'on' : ''} onClick={() => setFiltro(k)}>{t}</button>)}
      </div>
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Trabalhador</th><th>Equipa</th><th>Período</th><th>Dias úteis</th><th>Tipo</th><th>Notas</th><th></th></tr></thead>
          <tbody>
            {lista.map((x) => {
              const p = ref.pessoa[x.pessoa_id];
              const e = ref.equipa[p?.equipa_id];
              const agora = x.de <= hoje && hoje <= x.ate;
              return (
                <tr key={x.id}>
                  <td><strong>{p?.nome || '?'}</strong>{agora && <span className="pilula aviso" style={{ marginLeft: 6 }}>agora</span>}</td>
                  <td>{e ? <span className="eq-nome"><span className="q" style={{ background: e.cor }} />{e.nome}</span> : '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.de === x.ate ? dataCurta(deLocal(x.de)) : `${dataCurta(deLocal(x.de))} a ${dataCurta(deLocal(x.ate))}`}</td>
                  <td>{diasUteis(x.de, x.ate, ref.feriadoSet)}</td>
                  <td>{TIPOS_AUSENCIA[x.tipo]}</td>
                  <td>{x.notas || ''}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn peq" onClick={() => { setForm({ id: x.id, pessoa: x.pessoa_id, de: x.de, ate: x.ate, tipo: x.tipo, notas: x.notas || '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Editar</button>{' '}
                    <button className="btn peq perigo" onClick={() => apagar(x)}>Apagar</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!lista.length && <p className="mudo" style={{ padding: 16, margin: 0 }}>{filtro === 'proximas' ? 'Não há férias nem ausências marcadas daqui para a frente.' : 'Nada para mostrar.'}</p>}
      </div>
    </>
  );
}
