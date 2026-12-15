import { indicacoesDaVisita } from '../lib/indicacoes.js';
import { useEstreito } from '../lib/ecra.js';
import { marcarSobreposicoes, cargaPorDia, HORAS_DIA } from '../lib/carga.js';
import MapaVisitas from '../componentes/MapaVisitas.jsx';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { expandir } from '../lib/recorrencia.js';
import { hojeLisboa, inicioSemana, somaDias, isoDia, paraLocal, hora, deLocal, DIAS_CURTOS, DIAS_LONGOS, numeroSemana, dataCurta, MESES_CURTOS, diaSemana } from '../lib/datas.js';
import EditorIntervencao from '../componentes/EditorIntervencao.jsx';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const VISTAS = [['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês'], ['equipas', 'Equipas'], ['carga', 'Carga'], ['mapa', 'Mapa']];
let arrasto = null; // visita a ser arrastada no planeamento
const PX_MIN = 1.1; // altura de um minuto nas vistas de horas
const CHAVE_VISTA = 'wgm_vista';
const CHAVE_OCULTAS = 'wgm_equipas_ocultas';

function lerLocal(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } }
function gravarLocal(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } }

// período visível para cada vista
function periodo(vista, ref) {
  if (vista === 'dia' || vista === 'mapa') return [ref, somaDias(ref, 1)];
  if (vista === 'mes') {
    const primeiro = deLocal(`${ref.getUTCFullYear()}-${String(ref.getUTCMonth() + 1).padStart(2, '0')}-01`);
    const ini = inicioSemana(primeiro);
    return [ini, somaDias(ini, 42)];
  }
  const ini = inicioSemana(ref);
  return [ini, somaDias(ini, 7)];
}

// distribui visitas sobrepostas por faixas lado a lado
function faixas(lista) {
  const ord = [...lista].sort((a, b) => a.inicio - b.inicio || b.fim - a.fim);
  const grupos = [];
  let atual = [];
  let fimGrupo = 0;
  for (const v of ord) {
    if (atual.length && v.inicio >= fimGrupo) { grupos.push(atual); atual = []; fimGrupo = 0; }
    atual.push(v);
    fimGrupo = Math.max(fimGrupo, +v.fim);
  }
  if (atual.length) grupos.push(atual);
  const out = [];
  for (const g of grupos) {
    const fins = [];
    for (const v of g) {
      let f = fins.findIndex((fim) => fim <= v.inicio);
      if (f < 0) { f = fins.length; fins.push(0); }
      fins[f] = +v.fim;
      out.push({ v, faixa: f });
    }
    const n = fins.length;
    out.slice(out.length - g.length).forEach((x) => { x.n = n; });
  }
  return out;
}

export default function Planeamento() {
  const estreito = useEstreito();
  const ref = useReferencias();
  const hoje = hojeLisboa();
  const [vista, setVista] = useState(() => lerLocal(CHAVE_VISTA, 'semana'));
  const [data, setData] = useState(hoje);
  const [ocultas, setOcultas] = useState(() => new Set(lerLocal(CHAVE_OCULTAS, [])));
  const [dados, setDados] = useState(null);
  const [fimDeSemana, setFimDeSemana] = useState(false);
  const [aberta, setAberta] = useState(null);
  const [erro, setErro] = useState(null);

  const [de, ate] = periodo(vista, data);
  const chave = isoDia(de) + isoDia(ate);

  const carregar = useCallback(async () => {
    setErro(null);
    const [it, ex, rg, ind] = await Promise.all([
      supabase.from('mnt_intervencoes').select('*').eq('ativa', true),
      supabase.from('mnt_excecoes').select('*').gte('data_original', isoDia(somaDias(de, -21))).lt('data_original', isoDia(somaDias(ate, 21))),
      supabase.from('mnt_registos').select('id, jardim_id, equipa_id, intervencao_id, data_prevista, data').gte('data', isoDia(somaDias(de, -7))).lt('data', isoDia(somaDias(ate, 7))),
      supabase.from('mnt_indicacoes').select('id, jardim_id, tipo, a_partir_de, ate, estado, titulo').eq('estado', 'aberta'),
    ]);
    const e = [it, ex, rg, ind].find((r) => r.error);
    if (e) { setErro(e.error.message); return; }
    setDados({ intervencoes: it.data, excecoes: ex.data, registos: rg.data, indicacoes: ind.data });
  }, [chave]);

  useEffect(() => { carregar(); }, [carregar]);

  const todas = useMemo(() => {
    if (!dados) return [];
    const lista = expandir(dados.intervencoes, dados.excecoes, ref.feriadoSet, de, ate);
    // visitas com indicações por cumprir nesse jardim
    for (const v of lista) {
      const dia = isoDia(v.inicio);
      v.ind = indicacoesDaVisita(dados.indicacoes, v.jardim_id, dia).map((i) => i.titulo);
    }
    return marcarSobreposicoes(lista);
  }, [dados, chave, ref.feriadoSet]);
  const visitas = todas.filter((v) => !ocultas.has(v.equipa_id || 'sem'));

  function mudarVista(v) { setVista(v); gravarLocal(CHAVE_VISTA, v); }
  function alternarEquipa(id) {
    const n = new Set(ocultas);
    if (n.has(id)) n.delete(id); else n.add(id);
    setOcultas(n);
    gravarLocal(CHAVE_OCULTAS, [...n]);
  }
  function andar(sinal) {
    if (vista === 'dia' || vista === 'mapa') setData(somaDias(data, sinal));
    else if (vista === 'mes') setData(new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + sinal, 1)));
    else setData(somaDias(data, 7 * sinal));
  }
  function irDia(d) { setData(d); mudarVista('dia'); }

  function estado(v) {
    if (!dados) return '';
    const r = dados.registos.find((x) => (x.intervencao_id === v.intervencao_id && x.data_prevista === v.data_original) || (x.jardim_id === v.jardim_id && x.data === isoDia(v.inicio)));
    if (r) return 'feita';
    if (isoDia(v.inicio) < isoDia(hoje)) return 'falta';
    return '';
  }

  const equipasAtivas = ref.equipas.filter((e) => e.ativa);
  const equipaDe = (v) => ref.equipa[v.equipa_id] || { nome: 'Sem equipa', cor: '#9AA38A' };
  const abrir = (v) => setAberta({ ocorrencia: v });
  const mover = (v, dia, h, equipa_id) => {
    const ini = deLocal(isoDia(dia) + 'T' + h);
    if (+ini === +v.inicio && (equipa_id === undefined || equipa_id === v.equipa_id)) return;
    setAberta({ ocorrencia: v, mover: { inicio: ini, equipa_id } });
  };
  const nova = (d, h = '08:00', equipa_id = null) => setAberta({ nova: { inicio: isoDia(d) + 'T' + h + ':00', equipa_id } });

  // título do período
  let titulo;
  let sobre;
  if (vista === 'dia' || vista === 'mapa') { titulo = `${DIAS_LONGOS[diaSemana(data)].replace(/^./, (c) => c.toUpperCase())}, ${data.getUTCDate()} de ${MESES[data.getUTCMonth()]}`; sobre = ref.feriadoNome[isoDia(data)] || `Semana ${numeroSemana(data)}`; }
  else if (vista === 'mes') { titulo = `${MESES[data.getUTCMonth()].replace(/^./, (c) => c.toUpperCase())} de ${data.getUTCFullYear()}`; sobre = 'Mês'; }
  else {
    const ini = inicioSemana(data);
    const fim = somaDias(ini, 4);
    titulo = ini.getUTCMonth() === fim.getUTCMonth() ? `${ini.getUTCDate()} a ${fim.getUTCDate()} de ${MESES[fim.getUTCMonth()]}` : `${dataCurta(ini)} a ${dataCurta(fim)}`;
    sobre = `Semana ${numeroSemana(ini)} · ${ini.getUTCFullYear()}`;
  }

  const feitas = visitas.filter((v) => estado(v) === 'feita').length;
  const faltas = visitas.filter((v) => estado(v) === 'falta').length;
  const sobrepostas = visitas.filter((v) => v.sobre?.length).length;

  return (
    <>
      <div className="topo">
        <div>
          <div className="sobre">{sobre}</div>
          <h1>{titulo}</h1>
        </div>
        <div className="acoes barra-plan">
          <div className="segmentos" role="tablist" aria-label="Vista">
            {VISTAS.map(([k, t]) => <button key={k} role="tab" aria-selected={vista === k} className={vista === k ? 'on' : ''} onClick={() => mudarVista(k)}>{t}</button>)}
          </div>
          <button className="btn" onClick={() => andar(-1)} aria-label="Anterior">‹</button>
          <button className="btn" onClick={() => setData(hoje)}>Hoje</button>
          <button className="btn" onClick={() => andar(1)} aria-label="Seguinte">›</button>
          <input type="date" className="btn" value={isoDia(data)} onChange={(e) => e.target.value && setData(deLocal(e.target.value))} aria-label="Ir para a data" />
          <button className="btn prim nova-int" onClick={() => nova(vista === 'dia' ? data : somaDias(hoje, 1))} aria-label="Nova intervenção"><span className="mais">+</span><span className="txt"> Nova intervenção</span></button>
        </div>
      </div>

      <div className="filtro-equipas" aria-label="Equipas visíveis">
        {equipasAtivas.map((e) => (
          <button key={e.id} className={'feq' + (ocultas.has(e.id) ? ' off' : '')} onClick={() => alternarEquipa(e.id)} aria-pressed={!ocultas.has(e.id)} style={{ '--cor': e.cor }}>
            <span className="q" />{e.nome}
          </button>
        ))}
        <span className="legenda" style={{ marginLeft: 'auto' }}>
          <span>{visitas.length} visitas</span>
          <span>✓ registadas {feitas}</span>
          <span style={{ color: 'var(--aviso)' }}><span className="legenda-ponto" />passou sem registo {faltas}</span>
          {sobrepostas > 0 && <span style={{ color: 'var(--erro)', fontWeight: 700 }}>⚠ sobrepostas {sobrepostas}</span>}
          {visitas.some((v) => v.ind?.length && estado(v) !== 'feita') && <span>✎ com indicações {visitas.filter((v) => v.ind?.length && estado(v) !== 'feita').length}</span>}
        </span>
      </div>

      {erro && <div className="erro-caixa">{erro}</div>}
      {!dados ? <div className="mudo">A carregar…</div> : (
        <>
          {vista === 'carga' && <VistaCarga de={inicioSemana(data)} visitas={visitas} equipas={equipasAtivas.filter((e) => !ocultas.has(e.id))} ref_={ref} hoje={hoje} irDia={irDia} />}
          {vista === 'mapa' && <MapaVisitas visitas={visitas} ref_={ref} estado={estado} abrir={abrir} equipaDe={equipaDe} />}
          {estreito && !['mes', 'carga', 'mapa'].includes(vista) && <VistaLista vista={vista} de={vista === 'dia' ? data : inicioSemana(data)} visitas={visitas} equipas={equipasAtivas.filter((e) => !ocultas.has(e.id))} ref_={ref} estado={estado} abrir={abrir} nova={nova} hoje={hoje} equipaDe={equipaDe} />}
          {!estreito && vista === 'dia' && <VistaDia data={data} visitas={visitas} equipas={equipasAtivas.filter((e) => !ocultas.has(e.id))} semEquipa={visitas.some((v) => !v.equipa_id)} ref_={ref} estado={estado} abrir={abrir} nova={nova} hoje={hoje} mover={mover} />}
          {!estreito && vista === 'semana' && <VistaSemana de={de} visitas={visitas} fimDeSemana={fimDeSemana} setFimDeSemana={setFimDeSemana} ref_={ref} estado={estado} abrir={abrir} nova={nova} hoje={hoje} irDia={irDia} equipaDe={equipaDe} mover={mover} />}
          {vista === 'mes' && <VistaMes de={de} mes={data.getUTCMonth()} visitas={visitas} ref_={ref} estado={estado} abrir={abrir} hoje={hoje} irDia={irDia} equipaDe={equipaDe} />}
          {!estreito && vista === 'equipas' && <VistaEquipas de={inicioSemana(data)} visitas={visitas} fimDeSemana={fimDeSemana} setFimDeSemana={setFimDeSemana} equipas={equipasAtivas.filter((e) => !ocultas.has(e.id))} ref_={ref} estado={estado} abrir={abrir} hoje={hoje} irDia={irDia} />}
        </>
      )}

      {aberta && (
        <EditorIntervencao
          ocorrencia={aberta.ocorrencia}
          nova={aberta.nova}
          mover={aberta.mover}
          aoCopiar={(dados) => setAberta({ nova: dados })}
          key={aberta.nova ? 'n' + aberta.nova.inicio + (aberta.nova.jardim_id || '') : aberta.ocorrencia?.chave + (aberta.mover ? '+m' : '')}
          intervencao={aberta.ocorrencia && dados.intervencoes.find((i) => i.id === aberta.ocorrencia.intervencao_id)}
          excecao={aberta.ocorrencia && dados.excecoes.find((e) => e.intervencao_id === aberta.ocorrencia.intervencao_id && e.data_original === aberta.ocorrencia.data_original)}
          aoFechar={(mudou) => { setAberta(null); if (mudou) carregar(); }}
        />
      )}
    </>
  );
}

// ---------- grelha de horas (dia e semana) ----------

function limitesHoras(visitas) {
  let h0 = 7;
  let h1 = 19;
  for (const v of visitas) {
    h0 = Math.min(h0, v.inicio.getUTCHours());
    h1 = Math.max(h1, v.fim.getUTCHours() + (v.fim.getUTCMinutes() ? 1 : 0));
  }
  return [h0, Math.min(24, h1)];
}

function Bloco({ v, faixa, n, h0, cor, titulo, sub, st, abrir, arrastavel }) {
  const topo = ((v.inicio.getUTCHours() - h0) * 60 + v.inicio.getUTCMinutes()) * PX_MIN;
  const alt = Math.max(22, v.duracao_min * PX_MIN - 2);
  return (
    <button
      className={'bloco ' + st + (v.sobre?.length ? ' sobre' : '')}
      draggable={!!arrastavel && st !== 'feita'}
      onDragStart={(e) => { arrasto = { v, offsetMin: Math.round(e.nativeEvent.offsetY / PX_MIN / 15) * 15 }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', v.chave); }}
      onDragEnd={() => { arrasto = null; }}
      style={{ top: topo, height: alt, left: `calc(${(100 / n) * faixa}% + 2px)`, width: `calc(${100 / n}% - 4px)`, '--cor': cor }}
      onClick={(e) => { e.stopPropagation(); abrir(v); }}
      title={`${titulo} · ${hora(v.inicio)}–${hora(v.fim)}${sub ? ' · ' + sub : ''}${v.ind?.length ? ' · Indicações: ' + v.ind.join('; ') : ''}${v.sobre?.length ? ' · Sobreposta com ' + v.sobre.map((o) => hora(o.inicio)).join(', ') : ''}${arrastavel && st !== 'feita' ? ' · Arrasta para mudar o dia ou a hora' : ''}`}
    >
      <span className="bh">{v.sobre?.length ? '⚠ ' : ''}{hora(v.inicio)}{v.repete ? ' ↻' : ''}{st === 'feita' ? ' ✓' : ''}{v.ind?.length && st !== 'feita' ? <span className="ind-marca" aria-label="Tem indicações"> ✎</span> : ''}</span>
      <span className="bt">{titulo}</span>
      {sub && alt > 50 && <span className="bs">{sub}</span>}
    </button>
  );
}

function GrelhaHoras({ colunas, h0, h1, nova, mover }) {
  const horas = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const altura = (h1 - h0) * 60 * PX_MIN;
  return (
    <div className="horas-grelha">
      <div className="horas-in" style={{ gridTemplateColumns: `56px repeat(${colunas.length}, minmax(${colunas.length > 6 ? 118 : colunas.length > 5 ? 150 : 180}px, 1fr))` }}>
        <div className="hcab" />
        {colunas.map((c) => <div key={c.chave} className={'hcab' + (c.hoje ? ' hoje' : '')}>{c.cabecalho}</div>)}
        <div className="hregua" style={{ height: altura }}>
          {horas.map((h) => <div key={h} style={{ top: (h - h0) * 60 * PX_MIN }}>{String(h).padStart(2, '0')}:00</div>)}
        </div>
        {colunas.map((c) => (
          <div key={c.chave} className={'hcol' + (c.hoje ? ' hoje' : '')} style={{ height: altura }}
            onDragOver={(e) => { if (arrasto && mover) { e.preventDefault(); e.currentTarget.classList.add('alvo'); } }}
            onDragLeave={(e) => e.currentTarget.classList.remove('alvo')}
            onDrop={(e) => {
              e.preventDefault();
              e.currentTarget.classList.remove('alvo');
              if (!arrasto || !mover) return;
              const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
              let min = Math.round((y / PX_MIN - arrasto.offsetMin) / 15) * 15 + h0 * 60;
              min = Math.max(0, Math.min(23 * 60 + 45, min));
              const v = arrasto.v;
              arrasto = null;
              mover(v, c.dia, `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`, 'equipa_id' in c ? c.equipa_id : undefined);
            }}
            onDoubleClick={(e) => {
              const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
              const min = Math.round((y / PX_MIN) / 30) * 30 + h0 * 60;
              nova(c.dia, `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`, c.equipa_id || null);
            }}>
            {horas.map((h) => <div key={h} className="hlinha" style={{ top: (h - h0) * 60 * PX_MIN }} />)}
            {c.conteudo}
          </div>
        ))}
      </div>
    </div>
  );
}

function VistaDia({ data, visitas, equipas, semEquipa, ref_, estado, abrir, nova, hoje, mover }) {
  const [h0, h1] = limitesHoras(visitas);
  const cols = [...equipas];
  if (semEquipa) cols.push({ id: null, nome: 'Sem equipa', cor: '#9AA38A' });
  const ehHoje = isoDia(data) === isoDia(hoje);
  return (
    <>
      {!visitas.length && <p className="mudo">Sem visitas neste dia{ref_.feriadoNome[isoDia(data)] ? ` (${ref_.feriadoNome[isoDia(data)]})` : ''}.</p>}
      <GrelhaHoras h0={h0} h1={h1} nova={nova} mover={mover} colunas={cols.map((e) => ({
        chave: e.id || 'sem', dia: data, equipa_id: e.id, hoje: ehHoje,
        cabecalho: <><span className="cor" style={{ background: e.cor }} /> {e.nome}{e.chefe ? <small> · {e.chefe}</small> : null}</>,
        conteudo: faixas(visitas.filter((v) => (v.equipa_id || null) === e.id)).map(({ v, faixa, n }) => (
          <Bloco key={v.chave} v={v} faixa={faixa} n={n} h0={h0} cor={e.cor} st={estado(v)} abrir={abrir} arrastavel
            titulo={ref_.jardim[v.jardim_id]?.nome || '?'} sub={(v.pessoas || []).map((p) => ref_.pessoa[p]?.nome).filter(Boolean).join(', ')} />
        )),
      }))} />
      <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Duplo clique num espaço vazio para marcar uma intervenção nessa hora e equipa. Arrasta uma visita para outra hora ou outra equipa.</p>
    </>
  );
}

function VistaSemana({ de, visitas, fimDeSemana, setFimDeSemana, ref_, estado, abrir, nova, hoje, irDia, equipaDe, mover }) {
  const temFds = visitas.some((v) => diaSemana(v.inicio) > 4);
  const n = fimDeSemana || temFds ? 7 : 5;
  const dias = Array.from({ length: n }, (_, i) => somaDias(de, i));
  const [h0, h1] = limitesHoras(visitas);
  return (
    <>
      <GrelhaHoras h0={h0} h1={h1} nova={nova} mover={mover} colunas={dias.map((d) => {
        const iso = isoDia(d);
        return {
          chave: iso, dia: d, hoje: iso === isoDia(hoje),
          cabecalho: <button className="link-dia" onClick={() => irDia(d)}>{DIAS_CURTOS[diaSemana(d)]} {d.getUTCDate()}{ref_.feriadoNome[iso] ? <small className="fer"> · {ref_.feriadoNome[iso]}</small> : null}</button>,
          conteudo: faixas(visitas.filter((v) => isoDia(v.inicio) === iso)).map(({ v, faixa, n: nf }) => (
            <Bloco key={v.chave} v={v} faixa={faixa} n={nf} h0={h0} cor={equipaDe(v).cor} st={estado(v)} abrir={abrir} arrastavel
              titulo={ref_.jardim[v.jardim_id]?.nome || '?'} sub={equipaDe(v).nome} />
          )),
        };
      })} />
      <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Arrasta uma visita para outro dia ou outra hora; a plataforma pergunta se muda só essa ou a série.</p>
      {!temFds && <label className="mudo" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={fimDeSemana} onChange={(e) => setFimDeSemana(e.target.checked)} /> Mostrar sábado e domingo</label>}
    </>
  );
}

function VistaMes({ de, mes, visitas, ref_, estado, abrir, hoje, irDia, equipaDe }) {
  const MAX = 5;
  const dias = Array.from({ length: 42 }, (_, i) => somaDias(de, i));
  const porDia = {};
  for (const v of visitas) (porDia[isoDia(v.inicio)] ||= []).push(v);
  return (
    <div className="mes">
      {DIAS_CURTOS.map((d) => <div key={d} className="mcab">{d}</div>)}
      {dias.map((d) => {
        const iso = isoDia(d);
        const lista = porDia[iso] || [];
        const fora = d.getUTCMonth() !== mes;
        return (
          <div key={iso} className={'mdia' + (fora ? ' fora' : '') + (iso === isoDia(hoje) ? ' hoje' : '') + (diaSemana(d) > 4 ? ' fds' : '')}>
            <button className="mnum" onClick={() => irDia(d)}>{d.getUTCDate()}{ref_.feriadoNome[iso] ? <small className="fer"> {ref_.feriadoNome[iso]}</small> : null}</button>
            {lista.slice(0, MAX).map((v) => {
              const st = estado(v);
              return (
                <button key={v.chave} className={'mvis ' + st} style={{ '--cor': equipaDe(v).cor }} onClick={() => abrir(v)} title={`${ref_.jardim[v.jardim_id]?.nome} · ${hora(v.inicio)}–${hora(v.fim)} · ${equipaDe(v).nome}`}>
                  <span className="q" />{hora(v.inicio)} {ref_.jardim[v.jardim_id]?.nome}{st === 'feita' ? ' ✓' : v.ind?.length ? ' ✎' : ''}
                </button>
              );
            })}
            {lista.length > MAX && <button className="mmais" onClick={() => irDia(d)}>+{lista.length - MAX} mais</button>}
            {lista.length > 0 && (
              <button className="mpontos" onClick={() => irDia(d)} aria-label={`${lista.length} visitas, ver o dia`}>
                {[...new Set(lista.map((v) => equipaDe(v).cor))].map((c) => <span key={c} className="q" style={{ background: c }} />)}
                <b>{lista.length}</b>
                {lista.some((v) => estado(v) === 'falta') && <span className="legenda-ponto" />}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function VistaEquipas({ de, visitas, fimDeSemana, setFimDeSemana, equipas, ref_, estado, abrir, hoje, irDia }) {
  const temFds = visitas.some((v) => diaSemana(v.inicio) > 4);
  const nDias = fimDeSemana || temFds ? 7 : 5;
  const dias = Array.from({ length: nDias }, (_, i) => somaDias(de, i));
  const linhas = [...equipas];
  if (visitas.some((v) => !v.equipa_id)) linhas.push({ id: null, nome: 'Sem equipa', cor: '#9AA38A' });
  return (
    <>
      <div className="grelha">
        <div className="grelha-in" style={{ gridTemplateColumns: `170px repeat(${nDias}, minmax(150px, 1fr))` }}>
          <div className="gcab" style={{ borderLeft: 0 }}>Equipa</div>
          {dias.map((d) => {
            const iso = isoDia(d);
            return (
              <div key={iso} className={'gcab' + (iso === isoDia(hoje) ? ' hoje' : '')}>
                <button className="link-dia" onClick={() => irDia(d)}>{DIAS_CURTOS[diaSemana(d)]} {d.getUTCDate()}{iso === isoDia(hoje) ? ' · hoje' : ''}</button>
                {ref_.feriadoNome[iso] && <div className="fer">{ref_.feriadoNome[iso]}</div>}
              </div>
            );
          })}
          {linhas.map((eq) => (
            <React.Fragment key={eq.id || 'sem'}>
              <div className="gequipa">
                <span className="cor" style={{ background: eq.cor }} />
                <div><div style={{ fontWeight: 700 }}>{eq.nome}</div>{eq.chefe && <div className="mudo" style={{ fontSize: 13 }}>{eq.chefe}</div>}</div>
              </div>
              {dias.map((d) => {
                const iso = isoDia(d);
                return (
                  <div key={iso} className={'gcel' + (iso === isoDia(hoje) ? ' hoje' : '')}>
                    {visitas.filter((v) => (v.equipa_id || null) === eq.id && isoDia(v.inicio) === iso).map((v) => {
                      const st = estado(v);
                      return (
                        <button key={v.chave} className={'visita ' + st} style={{ borderLeftColor: eq.cor }} onClick={() => abrir(v)}>
                          <div className="h">{hora(v.inicio)}–{hora(v.fim)} {v.repete ? '↻' : ''}{v.alterada ? ' · alterada' : ''}{v.movidaFeriado ? ' · feriado' : ''}</div>
                          <div>{st === 'feita' ? '✓ ' : ''}{ref_.jardim[v.jardim_id]?.nome || '?'}{st !== 'feita' && v.ind?.length ? ' ✎' : ''}</div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Arrasta uma visita para outro dia ou outra hora; a plataforma pergunta se muda só essa ou a série.</p>
      {!temFds && <label className="mudo" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={fimDeSemana} onChange={(e) => setFimDeSemana(e.target.checked)} /> Mostrar sábado e domingo</label>}
    </>
  );
}

// telemóvel: agenda por dia (dia e semana) ou por equipa (equipas)
function VistaLista({ vista, de, visitas, equipas, ref_, estado, abrir, nova, hoje, equipaDe }) {
  const nDias = vista === 'dia' ? 1 : visitas.some((v) => diaSemana(v.inicio) > 4) ? 7 : 5;
  const dias = Array.from({ length: nDias }, (_, i) => somaDias(de, i));
  const porDia = (d, lista) => lista.filter((v) => isoDia(v.inicio) === isoDia(d)).sort((a, b) => a.inicio - b.inicio || (equipaDe(a).nome > equipaDe(b).nome ? 1 : -1));
  const Linha = ({ v, mostrarEquipa = true }) => {
    const st = estado(v);
    const eq = equipaDe(v);
    return (
      <button className={'agenda-linha ' + st} style={{ '--cor': eq.cor }} onClick={() => abrir(v)}>
        <span className="ag-hora">{hora(v.inicio)}<small>{hora(v.fim)}</small></span>
        <span className="ag-corpo">
          <strong>{ref_.jardim[v.jardim_id]?.nome || '?'}</strong>
          <small>{mostrarEquipa ? eq.nome : ''}{v.repete ? (mostrarEquipa ? ' · ' : '') + '↻' : ''}{v.ind?.length && st !== 'feita' ? ' · ✎ ' + v.ind.length + ' indicaç' + (v.ind.length > 1 ? 'ões' : 'ão') : ''}</small>
        </span>
        <span className="ag-estado">{v.sobre?.length ? <span style={{ color: 'var(--erro)' }} title="Sobreposta com outra visita da equipa">⚠</span> : st === 'feita' ? '✓' : st === 'falta' ? <span className="legenda-ponto" aria-label="passou sem registo" /> : ''}</span>
      </button>
    );
  };
  const CabDia = ({ d, n }) => (
    <div className={'agenda-dia' + (isoDia(d) === isoDia(hoje) ? ' hoje' : '')}>
      <span>{DIAS_LONGOS[diaSemana(d)].replace(/^./, (c) => c.toUpperCase())}, {d.getUTCDate()} {MESES[d.getUTCMonth()].slice(0, 3)}{ref_.feriadoNome[isoDia(d)] ? <em> · {ref_.feriadoNome[isoDia(d)]}</em> : null}</span>
      <span className="mudo">{n ? n + (n > 1 ? ' visitas' : ' visita') : 'sem visitas'}</span>
      <button className="btn peq" onClick={() => nova(d)} aria-label="Nova intervenção neste dia">+</button>
    </div>
  );
  if (vista === 'equipas') {
    return (
      <div className="agenda">
        {equipas.map((e) => {
          const dela = visitas.filter((v) => v.equipa_id === e.id);
          return (
            <section key={e.id} className="agenda-bloco">
              <div className="agenda-equipa" style={{ '--cor': e.cor }}><span className="q" />Equipa {e.nome}<span className="mudo">{e.chefe ? ' · ' + e.chefe : ''} · {dela.length} visitas</span></div>
              {dias.map((d) => {
                const l = porDia(d, dela);
                return l.length ? <div key={isoDia(d)}><div className="agenda-sub">{DIAS_CURTOS[diaSemana(d)]} {d.getUTCDate()}</div>{l.map((v) => <Linha key={v.chave} v={v} mostrarEquipa={false} />)}</div> : null;
              })}
              {!dela.length && <p className="mudo" style={{ margin: '6px 0' }}>Sem visitas nesta semana.</p>}
            </section>
          );
        })}
      </div>
    );
  }
  return (
    <div className="agenda">
      {dias.map((d) => {
        const l = porDia(d, visitas);
        return (
          <section key={isoDia(d)} className="agenda-bloco">
            <CabDia d={d} n={l.length} />
            {l.map((v) => <Linha key={v.chave} v={v} />)}
          </section>
        );
      })}
    </div>
  );
}

// carga de cada equipa por dia: horas-pessoa planeadas contra as disponíveis (pessoas presentes × 8 h)
function VistaCarga({ de, visitas, equipas, ref_, hoje, irDia }) {
  const temFds = visitas.some((v) => diaSemana(v.inicio) > 4);
  const dias = Array.from({ length: temFds ? 7 : 5 }, (_, i) => somaDias(de, i));
  const c = cargaPorDia({ visitas, dias, equipas, pessoas: ref_.pessoas, ausencias: ref_.ausencias, feriados: ref_.feriadoNacionalSet });
  const fmt = (h) => (Math.round(h * 2) / 2).toLocaleString('pt-PT');
  const nivel = (x) => (!x.disp ? (x.plan ? 'acima' : 'vazio') : x.plan / x.disp > 1 ? 'acima' : x.plan / x.disp >= 0.75 ? 'cheio' : 'folga');
  return (
    <>
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t tn carga">
          <thead><tr><th>Equipa</th>{dias.map((d) => <th key={isoDia(d)} className={isoDia(d) === isoDia(hoje) ? 'hoje' : ''}><button className="link-dia" onClick={() => irDia(d)}>{DIAS_CURTOS[diaSemana(d)]} {d.getUTCDate()}</button>{ref_.feriadoNome[isoDia(d)] ? <div className="fer">{ref_.feriadoNome[isoDia(d)]}</div> : null}</th>)}<th>Semana</th></tr></thead>
          <tbody>
            {equipas.map((e) => {
              const tot = dias.reduce((s, d) => { const x = c[e.id][isoDia(d)]; return { plan: s.plan + x.plan, disp: s.disp + x.disp }; }, { plan: 0, disp: 0 });
              return (
                <tr key={e.id}>
                  <th><span className="eq-nome"><span className="q" style={{ background: e.cor }} />{e.nome}</span><div className="mudo" style={{ fontSize: 12 }}>{c[e.id][isoDia(dias[0])].membros} pessoas</div></th>
                  {dias.map((d) => {
                    const x = c[e.id][isoDia(d)];
                    const pct = x.disp ? Math.min(100, (x.plan / x.disp) * 100) : x.plan ? 100 : 0;
                    return (
                      <td key={isoDia(d)} className={'carga-cel ' + nivel(x)} title={`${fmt(x.plan)} h planeadas de ${fmt(x.disp)} h disponíveis${x.ausentes ? ` · ${x.ausentes} ausente(s)` : ''}`}>
                        <div className="carga-num">{fmt(x.plan)}<span> / {fmt(x.disp)} h</span></div>
                        <div className="carga-barra"><span style={{ width: pct + '%' }} /></div>
                        {x.ausentes > 0 && <div className="carga-aus">{x.ausentes} ausente{x.ausentes > 1 ? 's' : ''}</div>}
                      </td>
                    );
                  })}
                  <td className={'carga-cel ' + nivel(tot)}><div className="carga-num">{fmt(tot.plan)}<span> / {fmt(tot.disp)} h</span></div><div className="carga-barra"><span style={{ width: (tot.disp ? Math.min(100, tot.plan / tot.disp * 100) : 0) + '%' }} /></div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Horas-pessoa: duração da visita × pessoas que vão (sem as ausentes; se ninguém foi escolhido, conta a equipa toda). Disponível: pessoas da equipa presentes × {HORAS_DIA} h, sem fins de semana nem feriados. Verde: há folga · amarelo: acima de 75% · vermelho: acima do disponível.</p>
    </>
  );
}
