import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { expandir } from '../lib/recorrencia.js';
import { hojeLisboa, somaDias, isoDia, hora, deLocal, DIAS_CURTOS, diaSemana, dataLonga, agoraLisboa } from '../lib/datas.js';
import { urlFoto, indicacoesDaVisita, TIPOS } from '../lib/indicacoes.js';

const TRABALHOS = ['Corte de relva', 'Mondas', 'Podas', 'Rega', 'Limpeza', 'Sopro de folhas', 'Fertilização', 'Tratamento', 'Plantação', 'Sebes', 'Outro'];
const FILA = 'wgm_fila_registos';

function lerFila() { try { return JSON.parse(localStorage.getItem(FILA) || '[]'); } catch { return []; } }
function gravarFila(f) { try { localStorage.setItem(FILA, JSON.stringify(f)); } catch { /* sem armazenamento */ } }

export default function EquipaLink({ token }) {
  const hoje = hojeLisboa();
  const [d, setD] = useState(null);
  const [erro, setErro] = useState(null);
  const [dia, setDia] = useState(isoDia(hoje));
  const [form, setForm] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [fila, setFila] = useState(lerFila);
  const [foto, setFoto] = useState(null);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('mnt_link_dados', { p_token: token });
    if (error) { setErro(mensagemErro(error)); return; }
    setD(data);
  }, [token]);

  // envia registos que ficaram guardados sem rede
  const enviarFila = useCallback(async () => {
    const pend = lerFila().filter((x) => x.token === token);
    if (!pend.length) return;
    const resto = lerFila().filter((x) => x.token !== token);
    for (const x of pend) {
      const { error } = await supabase.rpc('mnt_link_registar', { p_token: token, p: x.p });
      if (error && /fetch|network/i.test(error.message)) resto.push(x);
    }
    gravarFila(resto);
    setFila(resto);
    carregar();
  }, [token, carregar]);

  useEffect(() => { carregar(); enviarFila(); }, [carregar, enviarFila]);
  useEffect(() => {
    window.addEventListener('online', enviarFila);
    return () => window.removeEventListener('online', enviarFila);
  }, [enviarFila]);

  const feriados = useMemo(() => new Set(d?.feriados || []), [d]);
  const jardim = useMemo(() => Object.fromEntries((d?.jardins || []).map((j) => [j.id, j])), [d]);
  const pessoa = useMemo(() => Object.fromEntries((d?.pessoas || []).map((p) => [p.id, p])), [d]);

  const visitas = useMemo(() => {
    if (!d) return [];
    const de = deLocal(dia);
    return expandir(d.intervencoes, d.excecoes, feriados, de, somaDias(de, 1)).filter((v) => v.equipa_id === d.equipa.id);
  }, [d, dia, feriados]);

  if (erro) return <div className="tel"><div className="tel-corpo"><h1>Link sem acesso</h1><div className="erro-caixa">{erro}</div></div></div>;
  if (!d) return <div className="tel"><div className="tel-corpo mudo">A carregar…</div></div>;

  const registoDe = (v) => d.registos.find((r) => (r.intervencao_id === v.intervencao_id && r.data_prevista === v.data_original) || (r.jardim_id === v.jardim_id && r.data === dia))
    || fila.find((x) => x.token === token && x.p.intervencao_id === v.intervencao_id && x.p.data_prevista === v.data_original);
  const foraPlano = d.registos.filter((r) => r.data === dia && !visitas.some((v) => v.jardim_id === r.jardim_id));

  const dias = Array.from({ length: 10 }, (_, i) => somaDias(hoje, i - 6)).filter((x) => diaSemana(x) < 5 || isoDia(x) === dia);
  const podeRegistar = dia <= isoDia(hoje);

  if (form) {
    return <Registar d={d} form={form} jardim={jardim} pessoa={pessoa} token={token}
      aoFechar={(r) => {
        setForm(null);
        if (r === 'ok') { setAviso('Visita registada. Obrigado!'); carregar(); }
        if (r === 'fila') { setAviso('Sem rede: o registo ficou guardado no telemóvel e é enviado quando houver ligação.'); setFila(lerFila()); }
      }} />;
  }

  return (
    <div className="tel">
      <header className="tel-topo">
        <img src="./logo-branco.svg" alt="We Garden" className="tel-logo" />
        <span className="peq">Link da equipa {d.equipa.nome}</span>
        <h1 style={{ fontSize: 24 }}>{dia === isoDia(hoje) ? 'Jardins de hoje' : dataLonga(deLocal(dia))}</h1>
        <span className="peq">{d.equipa.chefe ? 'Chefe: ' + d.equipa.chefe : ''}</span>
      </header>
      <div className="tel-corpo">
        <div className="dias" role="tablist" aria-label="Dia">
          {dias.map((x) => {
            const iso = isoDia(x);
            return (
              <button key={iso} role="tab" aria-selected={iso === dia} className={iso === dia ? 'on' : ''} onClick={() => { setDia(iso); setAviso(null); }}>
                {iso === isoDia(hoje) ? 'Hoje' : DIAS_CURTOS[diaSemana(x)]}<br />{x.getUTCDate()}
              </button>
            );
          })}
        </div>
        {aviso && <div className="ok-caixa" role="status">{aviso}</div>}
        {fila.filter((x) => x.token === token).length > 0 && <div className="pilula aviso" style={{ padding: 10 }}>{fila.filter((x) => x.token === token).length} registo(s) à espera de rede</div>}
        {feriados.has(dia) && <div className="pilula aviso" style={{ padding: 10 }}>Feriado</div>}
        {!visitas.length && <p className="mudo">Sem jardins planeados para este dia.</p>}
        {visitas.map((v) => {
          const j = jardim[v.jardim_id];
          const r = registoDe(v);
          return (
            <article key={v.chave} className={'jcard' + (r ? ' feita' : '')}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <h3>{j?.nome}</h3>
                <span className="mudo">{hora(v.inicio)}–{hora(v.fim)}</span>
              </div>
              {j?.morada && <a href={'https://maps.google.com/?q=' + encodeURIComponent(j.morada)} target="_blank" rel="noreferrer">{j.morada}</a>}
              {v.pessoas?.length > 0 && <div className="mudo">Planeado: {v.pessoas.map((p) => pessoa[p]?.nome).filter(Boolean).join(', ')}</div>}
              {v.notas && <div style={{ fontSize: 15 }}>{v.notas.replace(/Plano de fertilização: \S+/, '').trim()}</div>}
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {j?.plano_url && <a href={j.plano_url} target="_blank" rel="noreferrer">Plano do jardim</a>}
                {(v.notas || '').match(/Plano de fertilização: (\S+)/) && <a href={v.notas.match(/Plano de fertilização: (\S+)/)[1]} target="_blank" rel="noreferrer">Plano de fertilização</a>}
              </div>
              {indicacoesDaVisita(d.indicacoes, v.jardim_id, dia).map((i) => <CaixaIndicacao key={i.id} i={i} verFoto={setFoto} />)}
              {r ? <div style={{ fontWeight: 700, color: 'var(--verde-escuro)' }}>✓ Registada</div>
                : podeRegistar && <button className="btn prim grande" onClick={() => setForm({ visita: v, jardim_id: v.jardim_id, data: dia })}>Registar visita</button>}
            </article>
          );
        })}
        {foraPlano.map((r) => <article key={r.id} className="jcard feita"><h3>{jardim[r.jardim_id]?.nome}</h3><div style={{ fontWeight: 700, color: 'var(--verde-escuro)' }}>✓ Registada (fora do plano)</div></article>)}
        {podeRegistar && <button className="btn grande" onClick={() => setForm({ visita: null, jardim_id: '', data: dia })}>+ Visita fora do plano</button>}
      </div>
      {foto && <button className="foto-grande" onClick={() => setFoto(null)} aria-label="Fechar fotografia"><img src={foto} alt="Fotografia da indicação" /></button>}
    </div>
  );
}

// indicação do diretor, como aparece no cartão da visita
function CaixaIndicacao({ i, verFoto }) {
  return (
    <div className="tel-ind">
      <span className="etq">{i.tipo === 'recorrente' ? 'Em todas as visitas' : i.tipo === 'pontual' ? 'Só neste dia' : 'Indicação'}{i.autor_nome ? ' · ' + i.autor_nome : ''}</span>
      <h4>{i.titulo}</h4>
      {i.texto && <p>{i.texto}</p>}
      {i.fotos?.length > 0 && (
        <div className="fotos">{i.fotos.map((c) => <button key={c} onClick={() => verFoto(urlFoto(c))} style={{ padding: 0, border: 0, background: 'none' }} aria-label="Ver fotografia"><img src={urlFoto(c)} alt="" /></button>)}</div>
      )}
      {i.tarefas?.length > 0 && (
        <ul className="ind-tarefas">
          {i.tarefas.map((t) => <li key={t.id} className={t.feita_em ? 'on' : ''}><span className="caixa">{t.feita_em ? '✓' : ''}</span>{t.texto}</li>)}
        </ul>
      )}
    </div>
  );
}

function Registar({ d, form, jardim, pessoa, token, aoFechar }) {
  const v = form.visita;
  const fora = new Set((d.ausencias || []).filter((a) => a.de <= form.data && form.data <= a.ate).map((a) => a.pessoa_id));
  const daEquipa = d.pessoas.filter((p) => p.equipa_id === d.equipa.id || (p.equipas_extra || []).includes(d.equipa.id)).map((p) => p.id);
  const planeadas = v?.pessoas?.length ? v.pessoas : daEquipa;
  // o chefe que abre o link está sempre marcado por defeito
  // quem está de férias ou ausente nesse dia não vem marcado (pode marcar-se à mão)
  const iniciais = (d.equipa.chefe_id && !planeadas.includes(d.equipa.chefe_id) ? [d.equipa.chefe_id, ...planeadas] : planeadas).filter((id) => !fora.has(id));
  const agora = agoraLisboa();
  const [jid, setJid] = useState(form.jardim_id);
  const [hIni, setHIni] = useState(v ? hora(v.inicio) : '08:00');
  const [hFim, setHFim] = useState(() => {
    if (v) return hora(v.fim);
    return form.data === isoDia(agora) ? hora(agora).slice(0, 3) + (agora.getUTCMinutes() < 30 ? '00' : '30') : '12:00';
  });
  const [sel, setSel] = useState(iniciais);
  const [ajuste, setAjuste] = useState({});
  const [trab, setTrab] = useState([]);
  const [notas, setNotas] = useState('');
  const [outro, setOutro] = useState('');
  const [tarefas, setTarefas] = useState([]);
  const [cumpridas, setCumpridas] = useState([]);
  const [foto, setFoto] = useState(null);
  const [a, setA] = useState(false);
  const [erro, setErro] = useState(null);

  const [h1, m1] = hIni.split(':').map(Number);
  const [h2, m2] = hFim.split(':').map(Number);
  const base = Math.max(0, (h2 * 60 + m2 - h1 * 60 - m1) / 60);
  const horasDe = (id) => Math.max(0, base + (ajuste[id] || 0));
  const total = sel.reduce((s, id) => s + horasDe(id), 0) + (outro.trim() ? base : 0);
  const fmt = (n) => n.toLocaleString('pt-PT', { maximumFractionDigits: 2 });
  const inds = jid ? indicacoesDaVisita(d.indicacoes, jid, form.data) : [];
  const alterna = (lista, set, id) => set(lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);
  const lista = [...d.pessoas].sort((x, y) => (daEquipa.includes(y.id) - daEquipa.includes(x.id)) || x.nome.localeCompare(y.nome));

  async function enviar() {
    setErro(null);
    if (!jid) { setErro('Escolhe o jardim.'); return; }
    if (base <= 0) { setErro('A hora de fim tem de ser depois da hora de início.'); return; }
    if (!sel.length && !outro.trim()) { setErro('Escolhe quem esteve no jardim.'); return; }
    const p = {
      jardim_id: jid, intervencao_id: v?.intervencao_id || '', data_prevista: v?.data_original || '', data: form.data,
      hora_inicio: hIni, hora_fim: hFim, viatura_id: v?.viatura_id || '', trabalhos: trab, notas: notas.trim(),
      pessoas: [...sel.map((id) => ({ pessoa_id: id, horas: horasDe(id) })), ...(outro.trim() ? [{ nome_livre: outro.trim(), horas: base }] : [])],
      tarefas: tarefas.filter((t) => inds.some((i) => i.tarefas.some((x) => x.id === t))),
      indicacoes_feitas: cumpridas.filter((c) => inds.some((i) => i.id === c)),
    };
    setA(true);
    const { error } = await supabase.rpc('mnt_link_registar', { p_token: token, p });
    if (error) {
      if (/fetch|network/i.test(error.message) || !navigator.onLine) {
        gravarFila([...lerFila(), { token, p, em: Date.now() }]);
        aoFechar('fila');
        return;
      }
      setErro(mensagemErro(error));
      setA(false);
      return;
    }
    aoFechar('ok');
  }

  return (
    <div className="tel">
      <header className="tel-topo">
        <button onClick={() => aoFechar(null)} style={{ alignSelf: 'flex-start', background: 'none', border: 0, color: '#DCE8C0', padding: 0, minHeight: 32 }}>‹ Voltar</button>
        <h1 style={{ fontSize: 22 }}>{jid ? jardim[jid]?.nome : 'Visita fora do plano'}</h1>
        <span className="peq">{dataLonga(deLocal(form.data))} · Equipa {d.equipa.nome}</span>
      </header>
      <div className="tel-corpo">
        {!v && (
          <div className="campo">
            <label className="etq" htmlFor="rj">Jardim</label>
            <select id="rj" value={jid} onChange={(e) => setJid(e.target.value)}>
              <option value="">Escolher…</option>
              {d.jardins.map((j) => <option key={j.id} value={j.id}>{j.nome}</option>)}
            </select>
          </div>
        )}
        <div className="linha2">
          <div className="campo"><label className="etq" htmlFor="ri">Chegada</label><input id="ri" type="time" step="900" value={hIni} onChange={(e) => setHIni(e.target.value)} /></div>
          <div className="campo"><label className="etq" htmlFor="rf">Saída</label><input id="rf" type="time" step="900" value={hFim} onChange={(e) => setHFim(e.target.value)} /></div>
        </div>
        <div className="campo">
          <span className="etq">Quem esteve</span>
          <div className="chips">
            {lista.map((p) => (
              <button key={p.id} className={'chip' + (sel.includes(p.id) ? ' on' : '')} onClick={() => setSel(sel.includes(p.id) ? sel.filter((x) => x !== p.id) : [...sel, p.id])}>{sel.includes(p.id) ? '✓ ' : ''}{p.nome}</button>
            ))}
          </div>
          <input value={outro} onChange={(e) => setOutro(e.target.value)} placeholder="Outra pessoa (nome)" style={{ minHeight: 44, padding: '0 12px', border: '1px solid var(--borda)', borderRadius: 10 }} />
        </div>
        {sel.length > 0 && (
          <div className="campo">
            <span className="etq">Horas por pessoa</span>
            {sel.map((id) => (
              <div key={id} className="contador" style={{ justifyContent: 'space-between' }}>
                <span style={{ flex: 1 }}>{pessoa[id]?.nome}</span>
                <button onClick={() => setAjuste({ ...ajuste, [id]: (ajuste[id] || 0) - 0.5 })} aria-label={'Menos meia hora para ' + pessoa[id]?.nome}>−</button>
                <b>{fmt(horasDe(id))}h</b>
                <button onClick={() => setAjuste({ ...ajuste, [id]: (ajuste[id] || 0) + 0.5 })} aria-label={'Mais meia hora para ' + pessoa[id]?.nome}>+</button>
              </div>
            ))}
          </div>
        )}
        {inds.map((i) => (
          <div key={i.id} className="tel-ind">
            <span className="etq">{i.tipo === 'recorrente' ? 'Em todas as visitas' : i.tipo === 'pontual' ? 'Só neste dia' : 'Indicação'}{i.autor_nome ? ' · ' + i.autor_nome : ''}</span>
            <h4>{i.titulo}</h4>
            {i.texto && <p>{i.texto}</p>}
            {i.fotos?.length > 0 && <div className="fotos">{i.fotos.map((c) => <button key={c} onClick={() => setFoto(urlFoto(c))} style={{ padding: 0, border: 0, background: 'none' }} aria-label="Ver fotografia"><img src={urlFoto(c)} alt="" /></button>)}</div>}
            {i.tarefas.length > 0
              ? i.tarefas.map((t) => t.feita_em
                ? <div key={t.id} className="tarefa-tel feita"><span className="caixa on">✓</span>{t.texto}</div>
                : <button key={t.id} className={'tarefa-tel' + (tarefas.includes(t.id) ? ' on' : '')} onClick={() => alterna(tarefas, setTarefas, t.id)} aria-pressed={tarefas.includes(t.id)}><span className={'caixa' + (tarefas.includes(t.id) ? ' on' : '')}>{tarefas.includes(t.id) ? '✓' : ''}</span>{t.texto}</button>)
              : <button className={'tarefa-tel' + (cumpridas.includes(i.id) ? ' on' : '')} onClick={() => alterna(cumpridas, setCumpridas, i.id)} aria-pressed={cumpridas.includes(i.id)}><span className={'caixa' + (cumpridas.includes(i.id) ? ' on' : '')}>{cumpridas.includes(i.id) ? '✓' : ''}</span>Feito</button>}
          </div>
        ))}
        <div className="campo">
          <span className="etq">O que se fez</span>
          <div className="chips">{TRABALHOS.map((t) => <button key={t} className={'chip' + (trab.includes(t) ? ' on' : '')} onClick={() => setTrab(trab.includes(t) ? trab.filter((x) => x !== t) : [...trab, t])}>{t}</button>)}</div>
        </div>
        <div className="campo">
          <label className="etq" htmlFor="rn">Notas (pedidos do cliente, material em falta…)</label>
          <textarea id="rn" value={notas} onChange={(e) => setNotas(e.target.value)} />
        </div>
        {erro && <div className="erro-caixa" role="alert">{erro}</div>}
      </div>
      {foto && <button className="foto-grande" onClick={() => setFoto(null)} aria-label="Fechar fotografia"><img src={foto} alt="Fotografia da indicação" /></button>}
      <div className="fixo-baixo">
        <button className="btn prim grande" onClick={enviar} disabled={a}>{a ? 'A enviar…' : `Registar · ${sel.length + (outro.trim() ? 1 : 0)} pessoas · ${fmt(total)}h`}</button>
      </div>
    </div>
  );
}
