import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, somaDias, deLocal, dataCurta, hora, DIAS_CURTOS, diaSemana } from '../lib/datas.js';
import { expandir } from '../lib/recorrencia.js';
import { calcularAlertas, outrosAlertas } from '../lib/alertas.js';
import { marcarSobreposicoes } from '../lib/carga.js';

// a plataforma substitui o Forms a partir deste dia: antes não há registos para comparar
const ARRANQUE = '2027-01-04';
import { TIPOS_AUSENCIA } from '../lib/ausencias.js';
import EditorIntervencao from '../componentes/EditorIntervencao.jsx';

// carrega o planeamento das próximas semanas e calcula os alertas
export function useAlertas(semanas = 8, feriadosDoAno = false) {
  const ref = useReferencias();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const de = hojeLisboa();
  const ateJanela = somaDias(de, semanas * 7);
  // feriados: até ao fim do ano (em dezembro, até ao fim do ano seguinte)
  const anoFer = de.getUTCFullYear() + (de.getUTCMonth() === 11 ? 1 : 0);
  const fimFer = deLocal(`${anoFer + 1}-01-01`);
  const ate = feriadosDoAno && fimFer > ateJanela ? fimFer : ateJanela;
  const carregar = useCallback(async () => {
    const desdeReg = isoDia(somaDias(de, -30)) > ARRANQUE ? isoDia(somaDias(de, -30)) : ARRANQUE;
    const [it, ex, tr, rg, hi, av] = await Promise.all([
      supabase.from('mnt_intervencoes').select('*').eq('ativa', true),
      supabase.from('mnt_excecoes').select('*').gte('data_original', isoDia(somaDias(de, -51))).lte('data_original', isoDia(somaDias(ate, 21))),
      supabase.from('mnt_alertas_tratados').select('chave'),
      supabase.from('mnt_registos').select('id, jardim_id, data, intervencao_id, data_prevista').gte('data', desdeReg),
      supabase.rpc('mnt_horas_ideais'),
      ref.veValores ? supabase.from('mnt_avisos').select('*').gte('criado_em', new Date(Date.now() - 120 * 864e5).toISOString()).order('criado_em', { ascending: false }) : Promise.resolve({ data: [] }),
    ]);
    const e = [it, ex].find((r) => r.error);
    if (e) { setErro(e.error.message); return; }
    setDados({ intervencoes: it.data, excecoes: ex.data, tratados: new Set((tr.data || []).map((x) => x.chave)), registos: rg.data || [], avencas: hi.data || [], avisos: av.data || [], desdeReg });
  }, [semanas, feriadosDoAno, ref.veValores]);
  useEffect(() => { carregar(); }, [carregar, ref.ausencias]);

  const alertas = useMemo(() => {
    if (!dados) return null;
    const todas = expandir(dados.intervencoes, dados.excecoes, ref.feriadoSet, de, ate);
    const janela = marcarSobreposicoes(todas.filter((v) => v.inicio < ateJanela));
    const comuns = { pessoas: ref.pessoas, equipas: ref.equipas, feriadoNome: ref.feriadoNome, tratados: dados.tratados, feriados: ref.feriados, jardim: ref.jardim };
    // ausências só no período escolhido; feriados até onde foi pedido
    const r = calcularAlertas({ ...comuns, visitas: janela, ausencias: ref.ausencias.filter((a) => a.ate >= isoDia(de)) });
    const passadas = dados.desdeReg < isoDia(de) ? expandir(dados.intervencoes, dados.excecoes, ref.feriadoSet, deLocal(dados.desdeReg), de) : [];
    r.outros = outrosAlertas({ passadas, futuras: janela, registos: dados.registos, avencas: dados.avencas, jardins: ref.jardins, tratados: dados.tratados, pessoas: ref.pessoas, hoje: de });
    r.porTratar += r.outros.porTratar;
    r.avisos = (dados.avisos || []).map((a) => ({ a, chave: 'aviso|' + a.id, tratado: dados.tratados.has('aviso|' + a.id) }));
    r.porTratar += r.avisos.filter((x) => !x.tratado).length;
    if (ate > ateJanela) {
      const longe = calcularAlertas({ ...comuns, visitas: todas.filter((v) => v.inicio >= ateJanela), ausencias: [] });
      for (const f of longe.feriados) {
        const mesmo = r.feriados.find((x) => x.data === f.data);
        if (mesmo) mesmo.visitas.push(...f.visitas); else r.feriados.push({ ...f, longe: true });
      }
      r.porTratarLonge = longe.porTratar;
    }
    // feriados da janela, mesmo sem visitas
    const comVisitas = new Set(r.feriados.map((f) => f.data));
    for (const f of ref.feriados) if (f.data >= isoDia(de) && f.data < isoDia(ate) && !comVisitas.has(f.data)) r.feriados.push({ data: f.data, nome: f.nome, visitas: [], longe: f.data >= isoDia(ateJanela) });
    for (const f of r.feriados) f.concelho = ref.feriados.find((x) => x.data === f.data)?.concelho || null;
    r.feriados.sort((x, y) => (x.data < y.data ? -1 : 1));
    return r;
  }, [dados, ref.ausencias, ref.pessoas, ref.feriados, ref.jardins]);

  return { alertas, dados, erro, carregar, setDados, ateJanela, fimFer: ate };
}

export function ContadorAlertas() {
  const { alertas } = useAlertas(8);
  if (!alertas?.porTratar) return null;
  return <span className="contador-al" aria-label={`${alertas.porTratar} alertas por tratar`}>{alertas.porTratar}</span>;
}

const intervalo = (a) => (a.de === a.ate ? dataCurta(deLocal(a.de)) : `${dataCurta(deLocal(a.de))} a ${dataCurta(deLocal(a.ate))}`);

export default function Alertas() {
  const ref = useReferencias();
  const [semanas, setSemanas] = useState(8);
  const [verTratados, setVerTratados] = useState(false);
  const [aberta, setAberta] = useState(null);
  const [erroAcao, setErroAcao] = useState(null);
  const { alertas, dados, erro, carregar, setDados, fimFer } = useAlertas(semanas, true);
  const [abertos, setAbertos] = useState(() => new Set());
  const alterna = (k) => setAbertos((x) => { const n = new Set(x); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  async function marcar(chaves, tratado) {
    setErroAcao(null);
    try {
      if (tratado) {
        const { data: u } = await supabase.auth.getUser();
        const r = await supabase.from('mnt_alertas_tratados').upsert(chaves.map((chave) => ({ chave, tratado_por: u.user?.email || null })), { onConflict: 'chave' });
        if (r.error) throw r.error;
      } else {
        const r = await supabase.from('mnt_alertas_tratados').delete().in('chave', chaves);
        if (r.error) throw r.error;
      }
      setDados((d) => { const t = new Set(d.tratados); chaves.forEach((c) => (tratado ? t.add(c) : t.delete(c))); return { ...d, tratados: t }; });
    } catch (e) { setErroAcao(mensagemErro(e)); }
  }

  const Linha = ({ x, extra }) => {
    const v = x.v;
    const eq = ref.equipa[v.equipa_id];
    return (
      <div className={'alerta-linha' + (x.tratado ? ' tratado' : '')}>
        <span className="al-dia">{DIAS_CURTOS[diaSemana(v.inicio)]} {dataCurta(v.inicio)}<small>{hora(v.inicio)}</small></span>
        <span className="al-corpo">
          <strong>{ref.jardim[v.jardim_id]?.nome || '?'}</strong>
          <small>{eq && <span className="eq-nome"><span className="q" style={{ background: eq.cor }} />{eq.nome}</span>}{extra ? ' · ' + extra : ''}{v.pessoas?.length ? '' : ' · equipa toda'}</small>
        </span>
        <span className="al-acoes">
          <button className="btn peq" onClick={() => setAberta(v)}>Abrir visita</button>
          <label className="al-tratado"><input type="checkbox" checked={x.tratado} onChange={(e) => marcar([x.chave], e.target.checked)} /> Tratado</label>
        </span>
      </div>
    );
  };

  const filtrar = (l) => l.filter((x) => verTratados || !x.tratado);

  return (
    <>
      <div className="topo">
        <div><div className="sobre">Próximas {semanas} semanas</div><h1>Alertas</h1></div>
        <div className="acoes">
          <select className="btn" value={semanas} onChange={(e) => setSemanas(Number(e.target.value))} aria-label="Período">
            {[2, 4, 8, 12, 26].map((n) => <option key={n} value={n}>Próximas {n} semanas</option>)}
          </select>
          <label className="mudo" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={verTratados} onChange={(e) => setVerTratados(e.target.checked)} /> Mostrar tratados</label>
        </div>
      </div>
      {(erro || erroAcao) && <div className="erro-caixa">{erro || erroAcao}</div>}
      {!alertas ? <p className="mudo">A carregar…</p> : (
        <>
          <div className={alertas.porTratar ? 'aviso-caixa' : 'ok-caixa'}>
            {alertas.porTratar ? <><strong>{alertas.porTratar} {alertas.porTratar > 1 ? 'visitas precisam' : 'visita precisa'} de atenção nas próximas {semanas} semanas.</strong> Abre cada visita e decide: troca quem vai, muda o dia ou cancela, e guarda só essa visita. Quando a pessoa ausente sai da visita ou a visita sai do feriado, o alerta desaparece sozinho. Se ficar como está, marca como tratado.</> : 'Nada por tratar nas próximas semanas.'}
          </div>

          <AvisosPropostas lista={filtrar(alertas.avisos || [])} total={(alertas.avisos || []).length} marcar={marcar} />

          <OutrosAlertas o={alertas.outros} filtrar={filtrar} Linha={Linha} marcar={marcar} ref_={ref} desdeReg={dados?.desdeReg} />

          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2>Férias e ausências</h2>
            {!alertas.ausencias.length && <p className="mudo" style={{ margin: 0 }}>Nenhuma ausência marcada afeta visitas planeadas. As férias marcam-se em <a href="#/equipas/ferias">Equipas › Férias e ausências</a>.</p>}
            {alertas.ausencias.map((g) => {
              const l = filtrar(g.visitas);
              const porTratar = g.visitas.filter((x) => !x.tratado);
              if (!l.length) return null;
              const eq = ref.equipa[g.pessoa.equipa_id];
              return (
                <div key={g.a.id} className="alerta-grupo">
                  <div className="alerta-cab">
                    <div>
                      <strong>{g.pessoa.nome}</strong> · {TIPOS_AUSENCIA[g.a.tipo]} · {intervalo(g.a)}
                      <div className="mudo">{eq ? 'Equipa ' + eq.nome : 'Sem equipa'}{g.chefe ? ' · é o chefe: quem o substituir fica com o link da equipa' : ''} · {g.visitas.length} {g.visitas.length > 1 ? 'visitas contam' : 'visita conta'} com {g.pessoa.nome}</div>
                    </div>
                    {porTratar.length > 1 && <button className="btn peq" onClick={() => marcar(porTratar.map((x) => x.chave), true)}>Marcar todas como tratadas</button>}
                  </div>
                  {l.map((x) => <Linha key={x.chave} x={x} />)}
                </div>
              );
            })}
          </section>

          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2>Feriados até ao fim de {somaDias(fimFer, -1).getUTCFullYear()}</h2>
            <p className="mudo" style={{ margin: '-4px 0 0' }}>Os feriados das próximas {semanas} semanas aparecem abertos; os outros abrem-se a carregar no feriado.</p>
            {!alertas.feriados.length && <p className="mudo" style={{ margin: 0 }}>Não há feriados neste período.</p>}
            {alertas.feriados.map((f) => {
              const l = filtrar(f.visitas);
              const porTratar = f.visitas.filter((x) => !x.tratado);
              const fds = diaSemana(deLocal(f.data)) > 4;
              const aberto = f.longe ? abertos.has(f.data) : true;
              const ano = deLocal(f.data).getUTCFullYear() !== hojeLisboa().getUTCFullYear() ? ' ' + deLocal(f.data).getUTCFullYear() : '';
              return (
                <div key={f.data} className="alerta-grupo">
                  <div className="alerta-cab">
                    <div>
                      {f.longe && f.visitas.length > 0
                        ? <button className="al-abrir" onClick={() => alterna(f.data)} aria-expanded={aberto}>{aberto ? '▾' : '▸'} <strong>{DIAS_CURTOS[diaSemana(deLocal(f.data))]} {dataCurta(deLocal(f.data))}{ano} · {f.nome}</strong></button>
                        : <strong>{DIAS_CURTOS[diaSemana(deLocal(f.data))]} {dataCurta(deLocal(f.data))}{ano} · {f.nome}</strong>}
                      {f.concelho && <span className="pilula" style={{ marginLeft: 8 }}>municipal · {f.concelho}</span>}
                      <div className="mudo">
                        {!f.visitas.length ? (fds ? 'Calha ao fim de semana; não há visitas marcadas.' : f.concelho ? `Não há visitas marcadas neste dia em jardins de ${f.concelho}.` : 'Não há visitas marcadas neste dia.')
                          : `${f.visitas.length} ${f.visitas.length > 1 ? 'visitas marcadas' : 'visita marcada'} neste feriado: o diretor de manutenções decide se se mantém, muda de dia ou se cancela`}
                      </div>
                    </div>
                    {porTratar.length > 1 && <button className="btn peq" onClick={() => marcar(porTratar.map((x) => x.chave), true)}>Marcar todas como tratadas</button>}
                  </div>
                  {aberto && l.map((x) => <Linha key={x.chave} x={x} extra={x.motivo === 'confirmar_concelho' ? `feriado de ${f.concelho}: confirmar o concelho do jardim` : 'marcada no feriado'} />)}
                </div>
              );
            })}
          </section>
        </>
      )}
      {aberta && dados && (
        <EditorIntervencao
          ocorrencia={aberta}
          intervencao={dados.intervencoes.find((i) => i.id === aberta.intervencao_id)}
          excecao={dados.excecoes.find((e) => e.intervencao_id === aberta.intervencao_id && e.data_original === aberta.data_original)}
          aoFechar={(mudou) => { setAberta(null); if (mudou) carregar(); }}
        />
      )}
    </>
  );
}

function OutrosAlertas({ o, filtrar, Linha, marcar, ref_, desdeReg }) {
  if (!o) return null;
  const fmt = (h) => (Math.round(h * 2) / 2).toLocaleString('pt-PT');
  const Jardim = ({ x, texto }) => (
    <div className={'alerta-linha' + (x.tratado ? ' tratado' : '')}>
      <span className="al-corpo" style={{ gridColumn: '1 / 3' }}><strong><a href={'#/jardins/' + x.j.id}>{x.j.nome}</a></strong><small>{texto}</small></span>
      <span className="al-acoes"><label className="al-tratado"><input type="checkbox" checked={x.tratado} onChange={(e) => marcar([x.chave], e.target.checked)} /> Tratado</label></span>
    </div>
  );
  const Grupo = ({ titulo, lista, ajuda, children }) => {
    const l = filtrar(lista);
    const por = lista.filter((x) => !x.tratado);
    if (!l.length) return null;
    return (
      <div className="alerta-grupo">
        <div className="alerta-cab">
          <div><strong>{titulo}</strong> · {lista.length}<div className="mudo">{ajuda}</div></div>
          {por.length > 1 && <button className="btn peq" onClick={() => marcar(por.map((x) => x.chave), true)}>Marcar todas como tratadas</button>}
        </div>
        {l.map(children)}
      </div>
    );
  };
  const vazio = ![o.sobre, o.semRegisto, o.horas, o.semVisitas, o.semAvenca].some((l) => filtrar(l).length);
  return (
    <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2>Planeamento e registos</h2>
      {vazio && <p className="mudo" style={{ margin: 0 }}>Sem sobreposições, visitas por registar nem diferenças nas horas das avenças.</p>}
      <Grupo titulo="Visitas sobrepostas" lista={o.sobre} ajuda="A mesma equipa tem duas visitas ao mesmo tempo. Muda a hora de uma delas ou passa-a para outra equipa.">
        {(x) => <Linha key={x.chave} x={x} extra={`cruza com ${ref_.jardim[x.o.jardim_id]?.nome || '?'} às ${hora(x.o.inicio)}`} />}
      </Grupo>
      <Grupo titulo="Visitas sem registo" lista={o.semRegisto} ajuda={`Passaram há mais de dois dias e a equipa não registou${desdeReg ? ' (desde ' + dataCurta(deLocal(desdeReg)) + ')' : ''}. Confirma com o chefe de equipa ou regista em Registos das equipas.`}>
        {(x) => <Linha key={x.chave} x={x} extra="sem registo" />}
      </Grupo>
      <Grupo titulo="Horas planeadas longe das horas ideais da avença" lista={o.horas} ajuda="Horas-pessoa planeadas nas próximas 4 semanas, convertidas para um mês, contra as horas ideais da avença (diferença acima de 25%).">
        {(x) => <Jardim key={x.chave} x={x} texto={`${fmt(x.mes)} h/mês planeadas · ideal ${fmt(x.ideal)} h/mês · ${x.mes > x.ideal ? '+' : ''}${Math.round(((x.mes - x.ideal) / x.ideal) * 100)}%`} />}
      </Grupo>
      <Grupo titulo="Com avença e sem visitas planeadas" lista={o.semVisitas} ajuda="Têm avença em vigor mas nenhuma visita no período escolhido.">
        {(x) => <Jardim key={x.chave} x={x} texto="sem visitas no período" />}
      </Grupo>
      <Grupo titulo="Com visitas e sem avença" lista={o.semAvenca} ajuda="Têm visitas planeadas mas nenhuma avença em vigor (os contratos ficam de fora).">
        {(x) => <Jardim key={x.chave} x={x} texto="sem avença em vigor" />}
      </Grupo>
    </section>
  );
}

// propostas adjudicadas pelo diretor: a direção e o escritório veem aqui o que foi criado
function AvisosPropostas({ lista, total, marcar }) {
  const ref = useReferencias();
  if (!ref.veValores || !total) return null;
  const quando = (d) => new Date(d).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });
  return (
    <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <h2>Propostas adjudicadas</h2>
      <p className="mudo" style={{ margin: '0 0 6px' }}>Quando o diretor de manutenções marca uma proposta como adjudicada, a plataforma cria o cliente, o jardim e a avença. Confirma os dados e completa a ficha do jardim; depois marca como visto.</p>
      {!lista.length && <p className="mudo" style={{ margin: 0 }}>Nada por ver.</p>}
      {lista.map(({ a, chave, tratado }) => (
        <div key={chave} className={'aviso-orc' + (tratado ? ' tratado' : '')}>
          <div>
            <strong>{a.titulo}</strong>
            <p>{a.texto}</p>
            <small className="mudo">{quando(a.criado_em)}{a.criado_por ? ' · ' + a.criado_por : ''}</small>
          </div>
          <span className="al-acoes">
            {a.jardim_id && ref.jardim[a.jardim_id] && <a className="btn peq" href={'#/jardins/' + a.jardim_id}>Abrir o jardim</a>}
            <label className="al-tratado"><input type="checkbox" checked={tratado} onChange={(e) => marcar([chave], e.target.checked)} /> Visto</label>
          </span>
        </div>
      ))}
    </section>
  );
}
