import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, somaDias, deLocal, dataCurta, hora, DIAS_CURTOS, diaSemana } from '../lib/datas.js';
import { expandir } from '../lib/recorrencia.js';
import { calcularAlertas } from '../lib/alertas.js';
import { TIPOS_AUSENCIA } from '../lib/ausencias.js';
import EditorIntervencao from '../componentes/EditorIntervencao.jsx';

// carrega o planeamento das próximas semanas e calcula os alertas
export function useAlertas(semanas = 8) {
  const ref = useReferencias();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const de = hojeLisboa();
  const ate = somaDias(de, semanas * 7);
  const carregar = useCallback(async () => {
    const [it, ex, tr] = await Promise.all([
      supabase.from('mnt_intervencoes').select('*').eq('ativa', true),
      supabase.from('mnt_excecoes').select('*').gte('data_original', isoDia(somaDias(de, -21))).lte('data_original', isoDia(somaDias(ate, 21))),
      supabase.from('mnt_alertas_tratados').select('chave'),
    ]);
    const e = [it, ex].find((r) => r.error);
    if (e) { setErro(e.error.message); return; }
    setDados({ intervencoes: it.data, excecoes: ex.data, tratados: new Set((tr.data || []).map((x) => x.chave)) });
  }, [semanas]);
  useEffect(() => { carregar(); }, [carregar, ref.ausencias]);

  const alertas = useMemo(() => {
    if (!dados) return null;
    const visitas = expandir(dados.intervencoes, dados.excecoes, ref.feriadoSet, de, ate);
    const r = calcularAlertas({ visitas, ausencias: ref.ausencias.filter((a) => a.ate >= isoDia(de)), pessoas: ref.pessoas, equipas: ref.equipas, feriadoNome: ref.feriadoNome, tratados: dados.tratados });
    // feriados da janela, mesmo sem visitas
    const comVisitas = new Set(r.feriados.map((f) => f.data));
    for (const f of ref.feriados) if (f.data >= isoDia(de) && f.data < isoDia(ate) && !comVisitas.has(f.data)) r.feriados.push({ data: f.data, nome: f.nome, visitas: [] });
    r.feriados.sort((x, y) => (x.data < y.data ? -1 : 1));
    return r;
  }, [dados, ref.ausencias, ref.pessoas, ref.feriados]);

  return { alertas, dados, erro, carregar, setDados };
}

export function ContadorAlertas() {
  const { alertas } = useAlertas(8);
  if (!alertas?.porTratar) return null;
  return <span className="contador" aria-label={`${alertas.porTratar} alertas por tratar`}>{alertas.porTratar}</span>;
}

const intervalo = (a) => (a.de === a.ate ? dataCurta(deLocal(a.de)) : `${dataCurta(deLocal(a.de))} a ${dataCurta(deLocal(a.ate))}`);

export default function Alertas() {
  const ref = useReferencias();
  const [semanas, setSemanas] = useState(8);
  const [verTratados, setVerTratados] = useState(false);
  const [aberta, setAberta] = useState(null);
  const [erroAcao, setErroAcao] = useState(null);
  const { alertas, dados, erro, carregar, setDados } = useAlertas(semanas);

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
            {alertas.porTratar ? <><strong>{alertas.porTratar} {alertas.porTratar > 1 ? 'visitas precisam' : 'visita precisa'} de atenção.</strong> Abre cada visita, troca quem vai ou muda o dia, e guarda só essa visita. Quando a pessoa ausente sai da visita, o alerta desaparece sozinho. Se ficar como está, marca como tratado.</> : 'Nada por tratar nas próximas semanas.'}
          </div>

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
            <h2>Feriados</h2>
            {!alertas.feriados.length && <p className="mudo" style={{ margin: 0 }}>Não há feriados neste período.</p>}
            {alertas.feriados.map((f) => {
              const l = filtrar(f.visitas);
              const porTratar = f.visitas.filter((x) => !x.tratado);
              const fds = diaSemana(deLocal(f.data)) > 4;
              return (
                <div key={f.data} className="alerta-grupo">
                  <div className="alerta-cab">
                    <div>
                      <strong>{DIAS_CURTOS[diaSemana(deLocal(f.data))]} {dataCurta(deLocal(f.data))} · {f.nome}</strong>
                      <div className="mudo">
                        {!f.visitas.length ? (fds ? 'Calha ao fim de semana; não há visitas marcadas.' : 'Não há visitas marcadas neste dia.')
                          : `${f.visitas.filter((x) => x.motivo === 'movida').length} passam para o dia útil seguinte · ${f.visitas.filter((x) => x.motivo === 'no_feriado').length} ficam marcadas no feriado`}
                      </div>
                    </div>
                    {porTratar.length > 1 && <button className="btn peq" onClick={() => marcar(porTratar.map((x) => x.chave), true)}>Marcar todas como tratadas</button>}
                  </div>
                  {l.map((x) => <Linha key={x.chave} x={x} extra={x.motivo === 'movida' ? 'passa para este dia por causa do feriado' : 'marcada no próprio feriado'} />)}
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
