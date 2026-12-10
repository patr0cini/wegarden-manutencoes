import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { expandir } from '../lib/recorrencia.js';
import { hojeLisboa, inicioSemana, somaDias, isoDia, paraLocal, hora, DIAS_CURTOS, numeroSemana, dataCurta, MESES_CURTOS, diaSemana } from '../lib/datas.js';
import EditorIntervencao from '../componentes/EditorIntervencao.jsx';

export default function Planeamento() {
  const ref = useReferencias();
  const hoje = hojeLisboa();
  const [semana, setSemana] = useState(() => inicioSemana(hoje));
  const [dados, setDados] = useState(null);
  const [fimDeSemana, setFimDeSemana] = useState(false);
  const [aberta, setAberta] = useState(null); // {ocorrencia} ou {nova: {...}}
  const [erro, setErro] = useState(null);

  const carregar = useCallback(async () => {
    setErro(null);
    const de = somaDias(semana, -21);
    const ate = somaDias(semana, 28);
    const [it, ex, rg] = await Promise.all([
      supabase.from('mnt_intervencoes').select('*').eq('ativa', true),
      supabase.from('mnt_excecoes').select('*').gte('data_original', isoDia(de)).lt('data_original', isoDia(ate)),
      supabase.from('mnt_registos').select('id, jardim_id, equipa_id, intervencao_id, data_prevista, data').gte('data', isoDia(somaDias(semana, -7))).lt('data', isoDia(somaDias(semana, 14))),
    ]);
    const e = [it, ex, rg].find((r) => r.error);
    if (e) { setErro(e.error.message); return; }
    setDados({ intervencoes: it.data, excecoes: ex.data, registos: rg.data });
  }, [semana]);

  useEffect(() => { carregar(); }, [carregar]);

  const visitas = useMemo(() => {
    if (!dados) return [];
    return expandir(dados.intervencoes, dados.excecoes, ref.feriadoSet, semana, somaDias(semana, 7));
  }, [dados, semana, ref.feriadoSet]);

  const temFimDeSemana = visitas.some((v) => diaSemana(v.inicio) > 4);
  const nDias = fimDeSemana || temFimDeSemana ? 7 : 5;
  const dias = Array.from({ length: nDias }, (_, i) => somaDias(semana, i));

  function estado(v) {
    const r = dados.registos.find((x) => (x.intervencao_id === v.intervencao_id && x.data_prevista === v.data_original) || (x.jardim_id === v.jardim_id && x.data === isoDia(v.inicio)));
    if (r) return 'feita';
    if (isoDia(v.inicio) < isoDia(hoje)) return 'falta';
    return '';
  }

  const linhas = [...ref.equipas.filter((e) => e.ativa)];
  if (visitas.some((v) => !v.equipa_id)) linhas.push({ id: null, nome: 'Sem equipa', cor: '#C9D1BC' });

  const fim = somaDias(semana, 4);
  const titulo = semana.getUTCMonth() === fim.getUTCMonth()
    ? `${semana.getUTCDate()} a ${fim.getUTCDate()} de ${MESES_CURTOS[fim.getUTCMonth()]}`
    : `${dataCurta(semana)} a ${dataCurta(fim)}`;

  const contagem = visitas.length;
  const feitas = dados ? visitas.filter((v) => estado(v) === 'feita').length : 0;
  const faltas = dados ? visitas.filter((v) => estado(v) === 'falta').length : 0;

  return (
    <>
      <div className="topo">
        <div>
          <div className="sobre">Semana {numeroSemana(semana)} · {semana.getUTCFullYear()}</div>
          <h1>Planeamento de {titulo}</h1>
        </div>
        <div className="acoes">
          <button className="btn" onClick={() => setSemana(somaDias(semana, -7))} aria-label="Semana anterior">‹</button>
          <button className="btn" onClick={() => setSemana(inicioSemana(hoje))}>Hoje</button>
          <button className="btn" onClick={() => setSemana(somaDias(semana, 7))} aria-label="Semana seguinte">›</button>
          <button className="btn prim" onClick={() => setAberta({ nova: { inicio: paraLocal(somaDias(hoje, 1)).slice(0, 11) + '08:00:00' } })}>+ Nova intervenção</button>
        </div>
      </div>

      <div className="legenda">
        <span><span className="q" style={{ background: 'var(--erva)' }} />Registada ({feitas})</span>
        <span><span className="q" style={{ background: '#fff' }} />Planeada</span>
        <span><span className="q" style={{ background: 'var(--aviso-bg)' }} />Passou sem registo ({faltas})</span>
        <span>↻ repete-se</span>
        <span>{contagem} visitas na semana</span>
        {!temFimDeSemana && (
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={fimDeSemana} onChange={(e) => setFimDeSemana(e.target.checked)} /> Mostrar sábado e domingo
          </label>
        )}
      </div>

      {erro && <div className="erro-caixa">{erro}</div>}
      {!dados ? <div className="mudo">A carregar a semana…</div> : (
        <div className="grelha">
          <div className="grelha-in" style={{ gridTemplateColumns: `170px repeat(${nDias}, minmax(150px, 1fr))` }}>
            <div className="gcab" style={{ borderLeft: 0 }}>Equipa</div>
            {dias.map((d) => {
              const iso = isoDia(d);
              const fer = ref.feriadoNome[iso];
              return (
                <div key={iso} className={'gcab' + (iso === isoDia(hoje) ? ' hoje' : '')}>
                  {DIAS_CURTOS[diaSemana(d)]} {d.getUTCDate()}{iso === isoDia(hoje) ? ' · hoje' : ''}
                  {fer && <div className="fer">{fer}</div>}
                </div>
              );
            })}
            {linhas.map((eq) => (
              <React.Fragment key={eq.id || 'sem'}>
                <div className="gequipa">
                  <span className="cor" style={{ background: eq.cor }} />
                  <div>
                    <div style={{ fontWeight: 700 }}>{eq.nome}</div>
                    {eq.chefe && <div className="mudo" style={{ fontSize: 13 }}>{eq.chefe}</div>}
                  </div>
                </div>
                {dias.map((d) => {
                  const iso = isoDia(d);
                  const doDia = visitas.filter((v) => (v.equipa_id || null) === eq.id && isoDia(v.inicio) === iso);
                  return (
                    <div key={iso} className={'gcel' + (iso === isoDia(hoje) ? ' hoje' : '')}>
                      {doDia.map((v) => {
                        const st = estado(v);
                        const j = ref.jardim[v.jardim_id];
                        return (
                          <button key={v.chave} className={'visita ' + st} style={{ borderLeftColor: eq.cor }} onClick={() => setAberta({ ocorrencia: v })}>
                            <div className="h">{hora(v.inicio)}–{hora(v.fim)} {v.repete ? '↻' : ''}{v.alterada ? ' · alterada' : ''}{v.movidaFeriado ? ' · feriado' : ''}</div>
                            <div>{st === 'feita' ? '✓ ' : ''}{j ? j.nome : '?'}</div>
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
      )}

      {aberta && (
        <EditorIntervencao
          ocorrencia={aberta.ocorrencia}
          nova={aberta.nova}
          intervencao={aberta.ocorrencia && dados.intervencoes.find((i) => i.id === aberta.ocorrencia.intervencao_id)}
          excecao={aberta.ocorrencia && dados.excecoes.find((e) => e.intervencao_id === aberta.ocorrencia.intervencao_id && e.data_original === aberta.ocorrencia.data_original)}
          aoFechar={(mudou) => { setAberta(null); if (mudou) carregar(); }}
        />
      )}
    </>
  );
}
