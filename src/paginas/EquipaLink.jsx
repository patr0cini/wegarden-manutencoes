import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { expandir } from '../lib/recorrencia.js';
import { hojeLisboa, somaDias, isoDia, hora, deLocal, DIAS_CURTOS, diaSemana, dataLonga, agoraLisboa } from '../lib/datas.js';
import { urlFoto, indicacoesDaVisita, TIPOS } from '../lib/indicacoes.js';
import { pastaEquipa, enviarFotoRegisto, urlFotoRegisto } from '../lib/fotosRegisto.js';
import { distanciaKm } from '../lib/geo.js';

// link de teste (#/e/teste): dados inventados, nada vai para a base de dados
const ERICEIRA = { lat: 38.9629, lng: -9.4153 };
function dadosTeste() {
  const hoje = isoDia(hojeLisboa());
  const eq = 'eq-teste';
  const vis = (id, jid, h, dur) => ({ id, jardim_id: jid, equipa_id: eq, inicio: `${hoje}T${h}:00`, duracao_min: dur, rrule: null, pessoas: [], viatura_id: null, notas: null, ativa: true, saltar_feriados: false });
  return {
    teste: true,
    equipa: { id: eq, nome: 'Teste', cor: '#91B03E', chefe: 'Chefe de teste', chefe_id: 'p1' },
    pessoas: [{ id: 'p1', nome: 'Chefe de teste', equipa_id: eq }, { id: 'p2', nome: 'Trabalhador A', equipa_id: eq }, { id: 'p3', nome: 'Trabalhador B', equipa_id: eq }],
    viaturas: [],
    jardins: [
      { id: 'j1', nome: 'Jardim de teste · Ericeira', morada: 'Praça da República, Ericeira', plano_url: null, ...ERICEIRA },
      { id: 'j2', nome: 'Jardim de teste · onde estiveres', morada: null, plano_url: null, lat: null, lng: null },
    ],
    intervencoes: [vis('i1', 'j1', '08:30', 180), vis('i2', 'j2', '14:00', 150)],
    excecoes: [], feriados: [], registos: [], ausencias: [], presencas: [],
    indicacoes: [
      { id: 'n1', jardim_id: 'j1', tipo: 'ate_feita', a_partir_de: hoje, ate: null, estado: 'aberta', titulo: 'Sebe da entrada e canteiro norte', autor_nome: 'Diretor de manutenções', fotos: [],
        texto: 'O cliente pediu a sebe ao nível do muro. Mondar à mão, sem herbicida.', tarefas: [{ id: 't1', texto: 'Baixar a sebe da entrada', feita_em: null }, { id: 't2', texto: 'Mondar o canteiro norte', feita_em: null }, { id: 't3', texto: 'Verificar os gotejadores', feita_em: null }] },
      { id: 'n2', jardim_id: 'j1', tipo: 'recorrente', a_partir_de: hoje, ate: null, estado: 'aberta', titulo: 'Recolher a relva cortada', autor_nome: 'Diretor de manutenções', fotos: [], texto: null, tarefas: [] },
    ],
  };
}

const TRABALHOS = ['Corte de relva', 'Mondas', 'Podas', 'Rega', 'Limpeza', 'Sopro de folhas', 'Fertilização', 'Tratamento', 'Plantação', 'Sebes', 'Outro'];
const FILA = 'wgm_fila_registos';
const FILA_PRES = 'wgm_fila_presencas';
const semRede = (e) => /fetch|network|load failed/i.test(e?.message || '') || !navigator.onLine;

function lerJ(k, def) { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? def; } catch { return def; } }
function gravarJ(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } }
function lerFila() { return lerJ(FILA, []); }
function gravarFila(f) { gravarJ(FILA, f); }

// hora ao minuto (Date em hora de Lisboa)
function quarto(d) {
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
const lisboa = (iso) => new Date(new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Lisbon' }).replace(' ', 'T') + 'Z');

function posicao() {
  return new Promise((ok) => {
    if (!navigator.geolocation) { ok(null); return; }
    navigator.geolocation.getCurrentPosition((p) => ok(p.coords), () => ok(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  });
}

export default function EquipaLink({ token }) {
  const hoje = hojeLisboa();
  const [d, setD] = useState(null);
  const [erro, setErro] = useState(null);
  const [dia, setDia] = useState(isoDia(hoje));
  const [form, setForm] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [fila, setFila] = useState(lerFila);
  const [foto, setFoto] = useState(null);
  const [guardadoEm, setGuardadoEm] = useState(null); // plano visto sem rede
  const [filaPres, setFilaPres] = useState(() => lerJ(FILA_PRES, []));
  const [aMarcar, setAMarcar] = useState(null);
  const [aberto, setAberto] = useState(null); // visita em curso (ecrã do jardim)
  const teste = token === 'teste';
  const [log, setLog] = useState([]); // resultados do modo de teste

  useEffect(() => { if (teste) return; try { localStorage.setItem('wgm_link_equipa', token); } catch { /* sem armazenamento */ } }, [token]);

  const carregar = useCallback(async () => {
    if (token === 'teste') { setD((x) => x || dadosTeste()); return; }
    const { data, error } = await supabase.rpc('mnt_link_dados', { p_token: token });
    if (error) {
      const g = lerJ('wgm_plano_' + token, null);
      if (g && semRede(error)) { setD(g.d); setGuardadoEm(g.em); return; }
      setErro(mensagemErro(error));
      return;
    }
    setD(data);
    setGuardadoEm(null);
    gravarJ('wgm_plano_' + token, { em: new Date().toISOString(), d: data });
  }, [token]);

  // marcações de chegada/saída que ficaram sem rede
  const enviarPres = useCallback(async () => {
    if (token === 'teste') return;
    const pend = lerJ(FILA_PRES, []);
    if (!pend.length) return;
    const resto = [];
    for (const x of pend) {
      if (x.token !== token) { resto.push(x); continue; }
      const { error } = await supabase.rpc('mnt_link_presenca', x.args);
      if (error && semRede(error)) resto.push(x);
    }
    gravarJ(FILA_PRES, resto);
    setFilaPres(resto);
  }, [token]);

  // envia registos que ficaram guardados sem rede
  const enviarFila = useCallback(async () => {
    if (token === 'teste') return;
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

  useEffect(() => { carregar(); enviarPres().then(enviarFila); }, [carregar, enviarFila, enviarPres]);
  useEffect(() => {
    const f = () => enviarPres().then(enviarFila);
    window.addEventListener('online', f);
    return () => window.removeEventListener('online', f);
  }, [enviarFila, enviarPres]);

  async function marcar(v, tipo) {
    setAMarcar(v.chave + tipo);
    const c = await posicao();
    const args = { p_token: token, p_jardim: v.jardim_id, p_tipo: tipo, p_lat: c?.latitude ?? null, p_lng: c?.longitude ?? null, p_precisao: c ? Math.round(c.accuracy) : null, p_em: new Date().toISOString() };
    let data = null;
    let error = null;
    if (teste) {
      // calcula aqui o que o servidor calcularia
      let j = jardim[v.jardim_id];
      if (c && j.lat == null) { // o 2.º jardim de teste fica onde marcaste a chegada
        j = { ...j, lat: c.latitude, lng: c.longitude };
        setD((x) => ({ ...x, jardins: x.jardins.map((y) => (y.id === j.id ? j : y)) }));
      }
      const dist = c && j.lat != null ? Math.round(distanciaKm({ lat: c.latitude, lng: c.longitude }, j) * 1000) : null;
      data = { em: args.p_em, distancia_m: dist };
      setLog((l) => [...l, { tipo, jardim: j.nome, em: args.p_em, lat: c?.latitude, lng: c?.longitude, precisao: c ? Math.round(c.accuracy) : null, distancia_m: dist }]);
    } else {
      ({ data, error } = await supabase.rpc('mnt_link_presenca', args));
    }
    setAMarcar(null);
    const local = { jardim_id: v.jardim_id, data: isoDia(agoraLisboa()), tipo, em: args.p_em, distancia_m: data?.distancia_m ?? null, semGps: !c };
    if (error) {
      if (!semRede(error)) { setAviso(mensagemErro(error)); return; }
      const f = [...lerJ(FILA_PRES, []), { token, args, local }];
      gravarJ(FILA_PRES, f);
      setFilaPres(f);
      setAviso('Sem rede: a ' + (tipo === 'chegada' ? 'chegada' : 'saída') + ' ficou guardada no telemóvel e é enviada quando houver ligação.');
      if (tipo === 'chegada') setAberto(v);
      if (tipo === 'saida') setForm({ visita: v, jardim_id: v.jardim_id, data: isoDia(agoraLisboa()), marcas: lerJ(chaveMarcas(token, v), null) });
      return;
    }
    setD((x) => ({ ...x, presencas: [...(x.presencas || []), { ...local, em: data?.em || args.p_em }] }));
    // ao chegar, abre logo o jardim com as tarefas
    if (tipo === 'chegada') setAberto(v);
    // ao sair, abre logo o registo da visita com as horas preenchidas
    if (tipo === 'saida') { setForm({ visita: v, jardim_id: v.jardim_id, data: isoDia(agoraLisboa()), marcas: lerJ(chaveMarcas(token, v), null) }); return; }
    setAviso((tipo === 'chegada' ? 'Chegada' : 'Saída') + ' marcada às ' + quarto(lisboa(data?.em || args.p_em)) + (c ? '' : ' (sem localização: o telemóvel não deu a posição)') + '.');
  }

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

  const presencas = [...(d.presencas || []), ...filaPres.filter((x) => x.token === token).map((x) => x.local)];
  const presDe = (jid, dt) => presencas.filter((p) => p.jardim_id === jid && p.data === dt).sort((a, b) => (a.em < b.em ? -1 : 1));
  const registoDe = (v) => d.registos.find((r) => (r.intervencao_id === v.intervencao_id && r.data_prevista === v.data_original) || (r.jardim_id === v.jardim_id && r.data === dia))
    || fila.find((x) => x.token === token && x.p.intervencao_id === v.intervencao_id && x.p.data_prevista === v.data_original);
  const foraPlano = d.registos.filter((r) => r.data === dia && !visitas.some((v) => v.jardim_id === r.jardim_id));

  const dias = Array.from({ length: 10 }, (_, i) => somaDias(hoje, i - 6)).filter((x) => diaSemana(x) < 5 || isoDia(x) === dia);
  const podeRegistar = dia <= isoDia(hoje);

  if (aberto && !form) {
    const v = aberto;
    const ps = presDe(v.jardim_id, isoDia(hoje));
    return <JardimEmCurso d={d} v={v} j={jardim[v.jardim_id]} pessoa={pessoa} token={token} ch={ps.find((p) => p.tipo === 'chegada')} aMarcar={aMarcar}
      voltar={() => setAberto(null)} sair={() => { setAberto(null); marcar(v, 'saida'); }} />;
  }

  if (form) {
    return <Registar d={d} form={form} jardim={jardim} pessoa={pessoa} token={token} pres={presDe(form.jardim_id, form.data)} presDe={presDe} teste={teste}
      aoFechar={(r, p) => {
        setForm(null);
        if (r === 'teste') {
          setLog((l) => [...l, { tipo: 'registo', jardim: jardim[p.jardim_id]?.nome, p }]);
          setD((x) => ({ ...x, registos: [...x.registos, { id: 'r' + Date.now(), jardim_id: p.jardim_id, intervencao_id: p.intervencao_id, data_prevista: p.data_prevista, data: p.data }] }));
          setAviso('Teste: o registo não foi enviado. Vê em baixo o que teria sido guardado.');
          return;
        }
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
        {teste ? <div className="aviso-caixa"><strong>Link de teste.</strong> Os jardins e as pessoas são inventados e nada fica guardado na plataforma. A localização é a verdadeira do teu telemóvel. O 2.º jardim fica no sítio onde carregares em “Cheguei”, para veres a distância a mudar quando te afastares.</div> : <Instalar />}
        {guardadoEm && <div className="aviso-caixa" role="status">Sem rede. Este é o plano guardado no telemóvel em {new Date(guardadoEm).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. Os registos ficam guardados e seguem quando houver ligação.</div>}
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
              {dia === isoDia(hoje) && !r && (() => {
                const ps = presDe(v.jardim_id, dia);
                const ch = ps.find((p) => p.tipo === 'chegada');
                const sa = [...ps].reverse().find((p) => p.tipo === 'saida');
                const dist = (p) => (p.distancia_m != null ? ` · a ${p.distancia_m < 1000 ? p.distancia_m + ' m' : (p.distancia_m / 1000).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + ' km'}` : '');
                return (
                  <div className="presenca">
                    {ch && !sa && <button className="btn prim grande" onClick={() => setAberto(v)}>Abrir o jardim e as tarefas</button>}
                    {ch ? <span className="pres-ok">Chegada {quarto(lisboa(ch.em))}{dist(ch)}</span>
                      : <button className="btn grande" onClick={() => marcar(v, 'chegada')} disabled={!!aMarcar}>{aMarcar === v.chave + 'chegada' ? 'A marcar…' : '📍 Cheguei'}</button>}
                    {ch && (sa ? <span className="pres-ok">Saída {quarto(lisboa(sa.em))}{dist(sa)}</span>
                      : <button className="btn grande" onClick={() => marcar(v, 'saida')} disabled={!!aMarcar}>{aMarcar === v.chave + 'saida' ? 'A marcar…' : 'Saí e registar'}</button>)}
                  </div>
                );
              })()}
              {r ? <div style={{ fontWeight: 700, color: 'var(--verde-escuro)' }}>✓ Registada</div>
                : podeRegistar && <button className="btn prim grande" onClick={() => setForm({ visita: v, jardim_id: v.jardim_id, data: dia })}>Registar visita</button>}
            </article>
          );
        })}
        {foraPlano.map((r) => <article key={r.id} className="jcard feita"><h3>{jardim[r.jardim_id]?.nome}</h3><div style={{ fontWeight: 700, color: 'var(--verde-escuro)' }}>✓ Registada (fora do plano)</div></article>)}
        {podeRegistar && <button className="btn grande" onClick={() => setForm({ visita: null, jardim_id: '', data: dia })}>+ Visita fora do plano</button>}
        {teste && <ResultadosTeste log={log} pessoa={pessoa} recomecar={() => { try { Object.keys(localStorage).filter((k) => k.startsWith('wgm_marcas_teste_')).forEach((k) => localStorage.removeItem(k)); } catch { /* */ } setLog([]); setD(dadosTeste()); setAviso(null); }} />}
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
      {i.tarefas?.length > 0 && (
        <ul className="ind-tarefas">
          {i.tarefas.map((t) => <li key={t.id} className={t.feita_em ? 'on' : ''}><span className="caixa">{t.feita_em ? '✓' : ''}</span>{t.texto}</li>)}
        </ul>
      )}
      {i.texto && <p><strong>Notas:</strong> {i.texto}</p>}
      {i.fotos?.length > 0 && (
        <div className="fotos">{i.fotos.map((c) => <button key={c} onClick={() => verFoto(urlFoto(c))} style={{ padding: 0, border: 0, background: 'none' }} aria-label="Ver fotografia"><img src={urlFoto(c)} alt="" /></button>)}</div>
      )}
    </div>
  );
}

function Registar({ d, form, jardim, pessoa, token, pres, presDe, teste, aoFechar }) {
  const v = form.visita;
  const fora = new Set((d.ausencias || []).filter((a) => a.de <= form.data && form.data <= a.ate).map((a) => a.pessoa_id));
  const daEquipa = d.pessoas.filter((p) => p.equipa_id === d.equipa.id || (p.equipas_extra || []).includes(d.equipa.id)).map((p) => p.id);
  const planeadas = v?.pessoas?.length ? v.pessoas : daEquipa;
  // o chefe que abre o link está sempre marcado por defeito
  // quem está de férias ou ausente nesse dia não vem marcado (pode marcar-se à mão)
  const iniciais = (d.equipa.chefe_id && !planeadas.includes(d.equipa.chefe_id) ? [d.equipa.chefe_id, ...planeadas] : planeadas).filter((id) => !fora.has(id));
  const agora = agoraLisboa();
  const [jid, setJid] = useState(form.jardim_id);
  // com chegada/saída marcadas, as horas vêm daí
  const chegada = pres.find((p) => p.tipo === 'chegada');
  const saida = [...pres].reverse().find((p) => p.tipo === 'saida');
  const [hIni, setHIni] = useState(chegada ? quarto(lisboa(chegada.em)) : v ? hora(v.inicio) : '08:00');
  const [hFim, setHFim] = useState(() => {
    if (saida) return quarto(lisboa(saida.em));
    if (chegada && form.data === isoDia(agora)) return quarto(agora);
    if (v) return hora(v.fim);
    return form.data === isoDia(agora) ? hora(agora).slice(0, 3) + (agora.getUTCMinutes() < 30 ? '00' : '30') : '12:00';
  });
  const [sel, setSel] = useState(iniciais);
  const [ajuste, setAjuste] = useState({});
  const [trab, setTrab] = useState([]);
  const [notas, setNotas] = useState('');
  const [outro, setOutro] = useState('');
  // o que a equipa já foi marcando no ecrã do jardim
  const [tarefas, setTarefas] = useState(() => form.marcas?.tarefas || []);
  const [cumpridas, setCumpridas] = useState(() => form.marcas?.cumpridas || []);
  const [foto, setFoto] = useState(null);
  const [fotos, setFotos] = useState([]); // [{ caminho, momento }]
  const [aEnviarFoto, setAEnviarFoto] = useState(0);
  const [a, setA] = useState(false);

  async function juntarFotos(ficheiros, momento) {
    if (!ficheiros?.length) return;
    if (teste) { setFotos((l) => [...l, ...ficheiros.slice(0, 12 - l.length).map((f) => ({ caminho: URL.createObjectURL(f), momento, nome: f.name }))]); return; }
    if (!navigator.onLine) { setErro('Sem rede: as fotografias só se enviam com ligação. Podes registar a visita sem elas.'); return; }
    setErro(null);
    const pasta = await pastaEquipa(token);
    for (const f of [...ficheiros].slice(0, 12 - fotos.length)) {
      setAEnviarFoto((n) => n + 1);
      try {
        const caminho = await enviarFotoRegisto(f, pasta, momento);
        setFotos((l) => [...l, { caminho, momento }]);
      } catch (e) {
        setErro('Não foi possível enviar uma fotografia: ' + mensagemErro(e));
      } finally {
        setAEnviarFoto((n) => n - 1);
      }
    }
  }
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
      pessoas: [...sel.map((id) => ({ pessoa_id: id, horas: Math.round(horasDe(id) * 100) / 100 })), ...(outro.trim() ? [{ nome_livre: outro.trim(), horas: Math.round(base * 100) / 100 }] : [])],
      tarefas: tarefas.filter((t) => inds.some((i) => i.tarefas.some((x) => x.id === t))),
      indicacoes_feitas: cumpridas.filter((c) => inds.some((i) => i.id === c)),
      fotos: fotos.map((f) => f.caminho),
    };
    if (aEnviarFoto) { setErro('Espera que as fotografias acabem de enviar.'); return; }
    setA(true);
    if (teste) { aoFechar('teste', { ...p, fotos: fotos.map((f) => f.momento) }); return; }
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
        {chegada && <div className="mudo" style={{ fontSize: 14 }}>Horas preenchidas com a chegada{saida ? ' e a saída' : ''} marcada{saida ? 's' : ''} no jardim. Podes corrigir.</div>}
        <div className="linha2">
          <div className="campo"><label className="etq" htmlFor="ri">Chegada</label><input id="ri" type="time" step="60" value={hIni} onChange={(e) => setHIni(e.target.value)} /></div>
          <div className="campo"><label className="etq" htmlFor="rf">Saída</label><input id="rf" type="time" step="60" value={hFim} onChange={(e) => setHFim(e.target.value)} /></div>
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
            {i.tarefas.length > 0
              ? i.tarefas.map((t) => t.feita_em
                ? <div key={t.id} className="tarefa-tel feita"><span className="caixa on">✓</span>{t.texto}</div>
                : <button key={t.id} className={'tarefa-tel' + (tarefas.includes(t.id) ? ' on' : '')} onClick={() => alterna(tarefas, setTarefas, t.id)} aria-pressed={tarefas.includes(t.id)}><span className={'caixa' + (tarefas.includes(t.id) ? ' on' : '')}>{tarefas.includes(t.id) ? '✓' : ''}</span>{t.texto}</button>)
              : <button className={'tarefa-tel' + (cumpridas.includes(i.id) ? ' on' : '')} onClick={() => alterna(cumpridas, setCumpridas, i.id)} aria-pressed={cumpridas.includes(i.id)}><span className={'caixa' + (cumpridas.includes(i.id) ? ' on' : '')}>{cumpridas.includes(i.id) ? '✓' : ''}</span>Feito</button>}
            {i.texto && <p><strong>Notas:</strong> {i.texto}</p>}
            {i.fotos?.length > 0 && <div className="fotos">{i.fotos.map((c) => <button key={c} onClick={() => setFoto(urlFoto(c))} style={{ padding: 0, border: 0, background: 'none' }} aria-label="Ver fotografia"><img src={urlFoto(c)} alt="" /></button>)}</div>}
          </div>
        ))}
        <div className="campo">
          <span className="etq">O que se fez</span>
          <div className="chips">{TRABALHOS.map((t) => <button key={t} className={'chip' + (trab.includes(t) ? ' on' : '')} onClick={() => setTrab(trab.includes(t) ? trab.filter((x) => x !== t) : [...trab, t])}>{t}</button>)}</div>
        </div>
        <div className="campo">
          <span className="etq">Fotografias do trabalho</span>
          <div className="fotos-reg">
            {['antes', 'depois'].map((m) => (
              <label key={m} className="btn grande foto-btn">
                📷 {m === 'antes' ? 'Antes' : 'Depois'}
                <input type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { juntarFotos([...e.target.files], m); e.target.value = ''; }} />
              </label>
            ))}
          </div>
          {(fotos.length > 0 || aEnviarFoto > 0) && (
            <div className="fotos">
              {fotos.map((f) => (
                <span key={f.caminho} className="foto-mini">
                  <img src={(f.caminho.startsWith('blob:') ? f.caminho : urlFotoRegisto(f.caminho))} alt={'Fotografia ' + f.momento} onClick={() => setFoto((f.caminho.startsWith('blob:') ? f.caminho : urlFotoRegisto(f.caminho)))} />
                  <small>{f.momento}</small>
                  <button onClick={() => setFotos(fotos.filter((x) => x !== f))} aria-label="Tirar fotografia">×</button>
                </span>
              ))}
              {aEnviarFoto > 0 && <span className="mudo">A enviar {aEnviarFoto}…</span>}
            </div>
          )}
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

// convite para pôr o link como aplicação no ecrã do telemóvel
function Instalar() {
  const [evento, setEvento] = useState(null);
  const [fechado, setFechado] = useState(() => lerJ('wgm_instalar_fechado', false));
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  useEffect(() => {
    const f = (e) => { e.preventDefault(); setEvento(e); };
    window.addEventListener('beforeinstallprompt', f);
    return () => window.removeEventListener('beforeinstallprompt', f);
  }, []);
  if (standalone || fechado || (!evento && !ios)) return null;
  const fechar = () => { gravarJ('wgm_instalar_fechado', true); setFechado(true); };
  return (
    <div className="instalar">
      <img src="./icone-192.png" alt="" />
      <div>
        <strong>Pôr no ecrã do telemóvel</strong>
        <small>{evento ? 'Abre-se como uma aplicação, com o ícone We Garden, e mostra o plano mesmo sem rede.' : 'No Safari: botão Partilhar ▸ “Adicionar ao ecrã principal”. Abre-se com o ícone We Garden e mostra o plano mesmo sem rede.'}</small>
      </div>
      {evento && <button className="btn prim" onClick={async () => { evento.prompt(); await evento.userChoice; setEvento(null); }}>Instalar</button>}
      <button className="fechar" onClick={fechar} aria-label="Não mostrar mais">×</button>
    </div>
  );
}

// o que o link de teste teria guardado, para o chefe ou o escritório verem
function ResultadosTeste({ log, pessoa, recomecar }) {
  const [copiado, setCopiado] = useState(false);
  const h = (iso) => new Date(iso).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Lisbon' });
  const dist = (m) => (m == null ? 'sem distância' : m < 1000 ? `a ${m} m do jardim` : `a ${(m / 1000).toLocaleString('pt-PT', { maximumFractionDigits: 1 })} km do jardim`);
  const linhas = log.map((x) => {
    if (x.tipo === 'registo') {
      const p = x.p;
      return `Registo · ${x.jardim} · ${p.hora_inicio}–${p.hora_fim} · ${p.pessoas.map((q) => (q.nome_livre || pessoa[q.pessoa_id]?.nome) + ' ' + String(q.horas).replace('.', ',') + 'h').join(', ')}`
        + (p.trabalhos.length ? ' · ' + p.trabalhos.join(', ') : '') + (p.fotos.length ? ` · ${p.fotos.length} fotografia${p.fotos.length > 1 ? 's' : ''} (${p.fotos.join(', ')})` : '') + (p.notas ? ' · notas: ' + p.notas : '');
    }
    return `${x.tipo === 'chegada' ? 'Cheguei' : 'Saí'} · ${x.jardim} · ${h(x.em)} · ` + (x.lat != null ? `${dist(x.distancia_m)} · GPS ${x.lat.toFixed(5)}, ${x.lng.toFixed(5)} (precisão ±${x.precisao} m)` : 'sem localização (o telemóvel não deu a posição)');
  });
  async function copiar() {
    try { await navigator.clipboard.writeText('Teste do link das equipas\n' + linhas.join('\n')); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* sem área de transferência */ }
  }
  return (
    <section className="teste-res">
      <h3>Resultados do teste</h3>
      {!log.length && <p className="mudo" style={{ margin: 0 }}>Carrega em “Cheguei” num dos jardins. Cada marcação e cada registo aparecem aqui.</p>}
      <ol>{log.map((x, i) => (
        <li key={i}>
          {linhas[i]}
          {x.lat != null && <> · <a href={`https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`} target="_blank" rel="noreferrer">ver no mapa</a></>}
        </li>
      ))}</ol>
      {log.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn" onClick={copiar}>{copiado ? '✓ Copiado' : 'Copiar resultados'}</button><button className="btn" onClick={recomecar}>Recomeçar o teste</button></div>}
    </section>
  );
}

const chaveMarcas = (token, v) => `wgm_marcas_${token}_${v.chave}`;

// ecrã do jardim depois de "Cheguei": tarefas e notas, que a equipa vai marcando
function JardimEmCurso({ d, v, j, pessoa, token, ch, aMarcar, voltar, sair }) {
  const hojeIso = isoDia(agoraLisboa());
  const chave = chaveMarcas(token, v);
  const [m, setM] = useState(() => lerJ(chave, { tarefas: [], cumpridas: [] }));
  const [foto, setFoto] = useState(null);
  const inds = indicacoesDaVisita(d.indicacoes, v.jardim_id, hojeIso);
  const alt = (campo, id) => {
    const lista = m[campo].includes(id) ? m[campo].filter((x) => x !== id) : [...m[campo], id];
    const n = { ...m, [campo]: lista };
    setM(n);
    gravarJ(chave, n);
  };
  const total = inds.reduce((s, i) => s + (i.tarefas.filter((t) => !t.feita_em).length || 1), 0);
  const feitas = inds.reduce((s, i) => s + (i.tarefas.length ? i.tarefas.filter((t) => !t.feita_em && m.tarefas.includes(t.id)).length : m.cumpridas.includes(i.id) ? 1 : 0), 0);
  const notasVisita = (v.notas || '').replace(/Plano de fertilização: \S+/, '').trim();
  const fert = (v.notas || '').match(/Plano de fertilização: (\S+)/);
  return (
    <div className="tel">
      <header className="tel-topo">
        <button onClick={voltar} style={{ alignSelf: 'flex-start', background: 'none', border: 0, color: '#DCE8C0', padding: 0, minHeight: 32 }}>‹ Jardins de hoje</button>
        <h1 style={{ fontSize: 22 }}>{j?.nome}</h1>
        <span className="peq">No jardim{ch ? ' desde as ' + quarto(lisboa(ch.em)) : ''} · Equipa {d.equipa.nome}</span>
      </header>
      <div className="tel-corpo">
        {j?.morada && <a href={'https://maps.google.com/?q=' + encodeURIComponent(j.morada)} target="_blank" rel="noreferrer">{j.morada}</a>}
        {(j?.plano_url || fert) && (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {j?.plano_url && <a href={j.plano_url} target="_blank" rel="noreferrer">Plano do jardim</a>}
            {fert && <a href={fert[1]} target="_blank" rel="noreferrer">Plano de fertilização</a>}
          </div>
        )}
        {notasVisita && <div className="tel-ind"><span className="etq">Notas da visita</span><p style={{ margin: 0 }}>{notasVisita}</p></div>}
        <h2 style={{ margin: '4px 0 0', fontSize: 20 }}>Tarefas {inds.length > 0 && <span className="mudo" style={{ fontSize: 15 }}>· {feitas} de {total} feitas</span>}</h2>
        {!inds.length && <p className="mudo" style={{ margin: 0 }}>Não há tarefas nem notas do diretor para este jardim hoje. Faz a manutenção habitual.</p>}
        {inds.map((i) => (
          <div key={i.id} className="tel-ind">
            <span className="etq">{i.tipo === 'recorrente' ? 'Em todas as visitas' : i.tipo === 'pontual' ? 'Só neste dia' : 'Até estar feita'}{i.autor_nome ? ' · ' + i.autor_nome : ''}</span>
            <h4>{i.titulo}</h4>
            {i.tarefas.length > 0
              ? i.tarefas.map((t) => t.feita_em
                ? <div key={t.id} className="tarefa-tel feita"><span className="caixa on">✓</span>{t.texto}</div>
                : <button key={t.id} className={'tarefa-tel' + (m.tarefas.includes(t.id) ? ' on' : '')} onClick={() => alt('tarefas', t.id)} aria-pressed={m.tarefas.includes(t.id)}><span className={'caixa' + (m.tarefas.includes(t.id) ? ' on' : '')}>{m.tarefas.includes(t.id) ? '✓' : ''}</span>{t.texto}</button>)
              : <button className={'tarefa-tel' + (m.cumpridas.includes(i.id) ? ' on' : '')} onClick={() => alt('cumpridas', i.id)} aria-pressed={m.cumpridas.includes(i.id)}><span className={'caixa' + (m.cumpridas.includes(i.id) ? ' on' : '')}>{m.cumpridas.includes(i.id) ? '✓' : ''}</span>Feito</button>}
            {i.texto && <p><strong>Notas:</strong> {i.texto}</p>}
            {i.fotos?.length > 0 && <div className="fotos">{i.fotos.map((c) => <button key={c} onClick={() => setFoto(urlFoto(c))} style={{ padding: 0, border: 0, background: 'none' }} aria-label="Ver fotografia"><img src={urlFoto(c)} alt="" /></button>)}</div>}
          </div>
        ))}
        {inds.length > 0 && <p className="mudo" style={{ margin: 0, fontSize: 14 }}>Vai marcando o que fizeres. Fica guardado no telemóvel e passa para o registo quando carregares em “Saí e registar”.</p>}
      </div>
      <div className="fixo-baixo">
        <button className="btn prim grande" onClick={sair} disabled={!!aMarcar}>{aMarcar ? 'A marcar…' : 'Saí e registar'}</button>
      </div>
      {foto && <button className="foto-grande" onClick={() => setFoto(null)} aria-label="Fechar fotografia"><img src={foto} alt="" /></button>}
    </div>
  );
}
