import { localizarJardim } from '../lib/geo.js';
import { EditorAvaliacao } from './Avaliacao.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { lerRegra, escreverRegra, resumoRegra, proximasDatas, cortarRegra } from '../lib/recorrencia.js';
import { deLocal, isoDia, hora, paraLocal, somaDias, somaMin, dataLonga, DIAS_CURTOS, diaSemana } from '../lib/datas.js';
import { ListaIndicacoes } from './ListaIndicacoes.jsx';
import { ausentesNoDia, pertence, TIPOS_AUSENCIA } from '../lib/ausencias.js';

const FREQS = [['none', 'Não se repete'], ['daily', 'Diária'], ['weekly', 'Semanal'], ['monthly', 'Mensal'], ['yearly', 'Anual']];
const UNIDADE = { daily: ['dia', 'dias'], weekly: ['semana', 'semanas'], monthly: ['mês', 'meses'], yearly: ['ano', 'anos'] };

/**
 * ocorrencia: visita expandida (ao abrir a partir do planeamento)
 * intervencao: linha da série
 * nova: { inicio, jardim_id?, equipa_id?, duracao_min?, pessoas?, viatura_id?, notas? } para criar (também ao copiar)
 * mover: { inicio, equipa_id? } quando a visita foi arrastada no planeamento
 * aoCopiar(dados): abre uma visita nova com os dados desta
 */
export default function EditorIntervencao({ ocorrencia, intervencao, excecao, nova, mover, aoFechar, aoCopiar }) {
  const ref = useReferencias();
  const orig = ocorrencia || { inicio: deLocal(nova.inicio), duracao_min: nova.duracao_min || 120, equipa_id: nova.equipa_id || null, jardim_id: nova.jardim_id || null, pessoas: nova.pessoas || [], viatura_id: nova.viatura_id || null, notas: nova.notas || '' };
  const base = mover ? { ...orig, inicio: mover.inicio, equipa_id: mover.equipa_id !== undefined ? mover.equipa_id : orig.equipa_id } : orig;
  const serie = intervencao || null;
  const ehSerie = !!(serie && serie.rrule);

  const [jardimNome, setJardimNome] = useState(base.jardim_id ? ref.jardim[base.jardim_id]?.nome || '' : '');
  const [equipa, setEquipa] = useState(base.equipa_id);
  const [data, setData] = useState(isoDia(base.inicio));
  const [hIni, setHIni] = useState(hora(base.inicio));
  const [hFim, setHFim] = useState(hora(somaMin(base.inicio, base.duracao_min)));
  const [pessoas, setPessoas] = useState(base.pessoas || []);
  const [viatura, setViatura] = useState(base.viatura_id || '');
  const [notas, setNotas] = useState(base.notas || '');
  const [regra, setRegra] = useState(() => lerRegra(serie?.rrule, base.inicio));
  const saltar = false; // as visitas não mudam sozinhas de dia nos feriados
  const [avaliar, setAvaliar] = useState(false);
  const [avaliada, setAvaliada] = useState(false);
  const [ambito, setAmbito] = useState(null); // {acao: 'guardar'|'cancelar'}
  const [escolha, setEscolha] = useState('one');
  const [a, setA] = useState(false);
  const [erro, setErro] = useState(null);
  const [novaPessoa, setNovaPessoa] = useState('');

  const inicio = deLocal(data + 'T' + (hIni || '08:00'));
  const duracao = (() => {
    const [h1, m1] = (hIni || '0:0').split(':').map(Number);
    const [h2, m2] = (hFim || '0:0').split(':').map(Number);
    return h2 * 60 + m2 - (h1 * 60 + m1);
  })();
  const rrule = inicio ? escreverRegra(regra, inicio) : null;
  const previa = useMemo(() => {
    try { return inicio ? proximasDatas(rrule, inicio, ref.feriadoSet, saltar, 8) : []; } catch { return []; }
  }, [rrule, data, hIni, saltar]);

  const jardimEscolhido = ref.jardins.find((j) => j.nome.toLowerCase() === jardimNome.trim().toLowerCase());
  const pessoasOrd = [...ref.pessoas.filter((p) => p.ativa)].sort((x, y) => pertence(y, equipa) - pertence(x, equipa) || x.nome.localeCompare(y.nome));
  const ausentes = ausentesNoDia(ref.ausencias, data);
  const daEquipa = ref.pessoas.filter((p) => p.ativa && pertence(p, equipa));
  // quem conta para esta visita: os escolhidos, ou a equipa toda se ninguém foi escolhido
  const contam = pessoas.length ? pessoas : daEquipa.map((p) => p.id);
  const ausentesAqui = contam.filter((id) => ausentes.has(id)).map((id) => ref.pessoa[id]).filter(Boolean);

  const muda = (k, v) => setRegra({ ...regra, [k]: v });

  // localização = morada da ficha do jardim (Clientes e jardins)
  const [morada, setMorada] = useState(jardimEscolhido?.morada || '');
  useEffect(() => { setMorada(jardimEscolhido?.morada || ''); }, [jardimEscolhido?.id]);
  const mapa = morada.trim() ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(morada.trim()) : null;

  function validar() {
    if (!jardimNome.trim()) return 'Escolhe o jardim.';
    if (!inicio) return 'Data inválida.';
    if (duracao <= 0) return 'A hora de fim tem de ser depois da hora de início.';
    if (regra.freq === 'weekly' && !regra.dias.some(Boolean)) return 'Escolhe pelo menos um dia da semana.';
    if (regra.fim === 'ate' && regra.ate && regra.ate < deLocal(data)) return 'A data de fim é anterior ao início.';
    return null;
  }

  async function jardimId() {
    const m = morada.trim() || null;
    if (jardimEscolhido) {
      if ((jardimEscolhido.morada || null) !== m) {
        const { error } = await supabase.from('mnt_jardins').update({ morada: m }).eq('id', jardimEscolhido.id);
        if (error) throw error;
        if (m) await localizarJardim(jardimEscolhido, m);
        await ref.recarregar();
      }
      return jardimEscolhido.id;
    }
    const { data: j, error } = await supabase.from('mnt_jardins').insert({ nome: jardimNome.trim(), equipa_habitual_id: equipa, morada: m }).select().single();
    if (error) throw error;
    if (m) await localizarJardim(j, m);
    return j.id;
  }

  async function executar(acao, quais) {
    setA(true);
    setErro(null);
    try {
      const campos = {
        equipa_id: equipa || null,
        viatura_id: viatura || null,
        pessoas,
        notas: notas.trim() || null,
      };
      if (acao === 'guardar') {
        const jid = await jardimId();
        if (!serie) {
          const { error } = await supabase.from('mnt_intervencoes').insert({ ...campos, jardim_id: jid, inicio: paraLocal(inicio), duracao_min: duracao, rrule, saltar_feriados: saltar });
          if (error) throw error;
        } else if (!ehSerie || quais === 'all') {
          // mover a série inteira: aplica a diferença de dias à 1.ª visita
          const delta = Math.round((deLocal(data) - deLocal(ocorrencia.data_original)) / 86400000);
          const novoIni = deLocal(isoDia(somaDias(deLocal(serie.inicio), delta)) + 'T' + hIni);
          const { error } = await supabase.from('mnt_intervencoes').update({ ...campos, jardim_id: jid, inicio: paraLocal(novoIni), duracao_min: duracao, rrule: escreverRegra(regra, novoIni), saltar_feriados: saltar, atualizado_em: new Date().toISOString() }).eq('id', serie.id);
          if (error) throw error;
        } else if (quais === 'one') {
          const { error } = await supabase.from('mnt_excecoes').upsert({
            intervencao_id: serie.id, data_original: ocorrencia.data_original, cancelada: false,
            novo_inicio: paraLocal(inicio), nova_duracao_min: duracao, ...campos,
          }, { onConflict: 'intervencao_id,data_original' });
          if (error) throw error;
        } else if (quais === 'following') {
          const primeira = isoDia(deLocal(serie.inicio)) === ocorrencia.data_original;
          if (primeira) return executar('guardar', 'all');
          const corte = deLocal(ocorrencia.data_original);
          const r1 = await supabase.from('mnt_intervencoes').update({ rrule: cortarRegra(serie.rrule, corte), atualizado_em: new Date().toISOString() }).eq('id', serie.id);
          if (r1.error) throw r1.error;
          await supabase.from('mnt_excecoes').delete().eq('intervencao_id', serie.id).gte('data_original', ocorrencia.data_original);
          const r2 = await supabase.from('mnt_intervencoes').insert({ ...campos, jardim_id: jid, inicio: paraLocal(inicio), duracao_min: duracao, rrule, saltar_feriados: saltar, serie_origem_id: serie.id });
          if (r2.error) throw r2.error;
        }
      } else if (acao === 'cancelar') {
        if (!ehSerie || quais === 'all') {
          const { error } = await supabase.from('mnt_intervencoes').update({ ativa: false, atualizado_em: new Date().toISOString() }).eq('id', serie.id);
          if (error) throw error;
        } else if (quais === 'one') {
          const { error } = await supabase.from('mnt_excecoes').upsert({ intervencao_id: serie.id, data_original: ocorrencia.data_original, cancelada: true }, { onConflict: 'intervencao_id,data_original' });
          if (error) throw error;
        } else {
          const primeira = isoDia(deLocal(serie.inicio)) === ocorrencia.data_original;
          const upd = primeira ? { ativa: false } : { rrule: cortarRegra(serie.rrule, deLocal(ocorrencia.data_original)) };
          const { error } = await supabase.from('mnt_intervencoes').update({ ...upd, atualizado_em: new Date().toISOString() }).eq('id', serie.id);
          if (error) throw error;
        }
      }
      if (!jardimEscolhido && acao === 'guardar') await ref.recarregar();
      aoFechar(true);
    } catch (e) {
      setErro(mensagemErro(e));
      setA(false);
    }
  }

  function guardar() {
    const v = validar();
    if (v) { setErro(v); return; }
    if (ehSerie) { setEscolha('one'); setAmbito({ acao: 'guardar' }); } else executar('guardar', 'all');
  }
  function cancelarVisita() {
    if (ehSerie) { setEscolha('one'); setAmbito({ acao: 'cancelar' }); } else setAmbito({ acao: 'cancelar', simples: true });
  }

  async function adicionarPessoa() {
    const nome = novaPessoa.trim();
    if (!nome) return;
    const { data: p, error } = await supabase.from('mnt_pessoas').insert({ nome, equipa_id: equipa }).select().single();
    if (error) { setErro(mensagemErro(error)); return; }
    await ref.recarregar();
    setPessoas([...pessoas, p.id]);
    setNovaPessoa('');
  }

  const regraMudou = ehSerie && rrule !== serie.rrule;

  // ao arrastar uma visita, pergunta logo a que visitas se aplica
  useEffect(() => { if (mover) guardar(); }, []);
  function copiar() {
    aoCopiar({ inicio: paraLocal(inicio), jardim_id: jardimEscolhido?.id || null, equipa_id: equipa, duracao_min: duracao, pessoas, viatura_id: viatura || null, notas });
  }

  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Intervenção" onKeyDown={(e) => e.key === 'Escape' && !ambito && !avaliar && aoFechar(false)}>
      <div className="janela">
        <div className="topo">
          <div>
            <div className="sobre">{serie ? (ehSerie ? 'Visita de uma série' : 'Visita pontual') : 'Nova intervenção'}{ocorrencia ? ' · ' + dataLonga(deLocal(ocorrencia.data_original)) : ''}</div>
            <h1>{jardimNome || 'Escolher jardim'}</h1>
          </div>
          <button className="btn" onClick={() => aoFechar(false)}>Fechar</button>
        </div>

        <div className="colunas">
          <section className="cartao">
            <h2>Visita</h2>
            <div className="campo">
              <label className="etq" htmlFor="jd">Jardim</label>
              <input id="jd" list="lista-jardins" value={jardimNome} onChange={(e) => setJardimNome(e.target.value)} placeholder="Escreve para procurar…" autoComplete="off" />
              <datalist id="lista-jardins">{ref.jardins.filter((j) => j.ativo).map((j) => <option key={j.id} value={j.nome} />)}</datalist>
              {jardimNome.trim() && !jardimEscolhido && <span className="mudo">Jardim novo: é criado ao guardar.</span>}
              {jardimEscolhido?.cliente_id && ref.cliente[jardimEscolhido.cliente_id]?.nome !== jardimEscolhido.nome && <span className="mudo">Cliente: {ref.cliente[jardimEscolhido.cliente_id]?.nome}</span>}
            </div>
            {jardimNome.trim() && (
              <div className="campo">
                <label className="etq" htmlFor="lc">Localização</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input id="lc" value={morada} onChange={(e) => setMorada(e.target.value)} placeholder="Morada do jardim (rua, número, localidade)" style={{ flex: 1, minWidth: 0 }} />
                  {mapa && <a className="btn peq" href={mapa} target="_blank" rel="noreferrer" style={{ alignSelf: 'stretch', minHeight: 44 }}>Mapa</a>}
                </div>
                <span className="mudo" style={{ fontSize: 13 }}>É a morada da ficha do jardim em Clientes e jardins. Se a mudares aqui, muda lá também, ao guardar.</span>
              </div>
            )}
            <div className="campo">
              <span className="etq">Equipa</span>
              <div className="chips">
                {ref.equipas.filter((e) => e.ativa).map((e) => (
                  <button key={e.id} type="button" className={'chip' + (equipa === e.id ? ' on' : '')} onClick={() => setEquipa(e.id)}>
                    <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: e.cor, marginRight: 6 }} />{e.nome}
                  </button>
                ))}
              </div>
            </div>
            <div className="linha3">
              <div className="campo"><label className="etq" htmlFor="dt">Data</label><input id="dt" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
              <div className="campo"><label className="etq" htmlFor="hi">Início</label><input id="hi" type="time" value={hIni} onChange={(e) => setHIni(e.target.value)} step="900" /></div>
              <div className="campo"><label className="etq" htmlFor="hf">Fim</label><input id="hf" type="time" value={hFim} onChange={(e) => setHFim(e.target.value)} step="900" /></div>
            </div>
            <div className="campo">
              <span className="etq">Quem vai{!pessoas.length && daEquipa.length ? ' · se ninguém for escolhido, conta a equipa toda' : ''}</span>
              {ausentesAqui.length > 0 && (
                <div className="aviso-caixa" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '8px 12px' }}>
                  <span style={{ flex: 1 }}>{ausentesAqui.map((p) => `${p.nome} (${TIPOS_AUSENCIA[ausentes.get(p.id).tipo].toLowerCase()})`).join(', ')} {ausentesAqui.length > 1 ? 'estão ausentes' : 'está ausente'} neste dia.</span>
                  <button type="button" className="btn peq" onClick={() => setPessoas(contam.filter((id) => !ausentes.has(id)))}>Tirar desta visita</button>
                </div>
              )}
              <div className="chips">
                {pessoasOrd.map((p) => (
                  <button key={p.id} type="button" className={'chip' + (pessoas.includes(p.id) ? ' on' : '') + (ausentes.has(p.id) ? ' ausente' : '')} onClick={() => setPessoas(pessoas.includes(p.id) ? pessoas.filter((x) => x !== p.id) : [...pessoas, p.id])} title={ausentes.has(p.id) ? TIPOS_AUSENCIA[ausentes.get(p.id).tipo] + ' neste dia' : undefined}>{pessoas.includes(p.id) ? '✓ ' : ''}{p.nome}{ausentes.has(p.id) ? ' · ' + TIPOS_AUSENCIA[ausentes.get(p.id).tipo].toLowerCase() : ''}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={novaPessoa} onChange={(e) => setNovaPessoa(e.target.value)} placeholder="Acrescentar pessoa…" style={{ flex: 1, minHeight: 40, padding: '0 12px', border: '1px solid var(--borda)', borderRadius: 10 }} onKeyDown={(e) => e.key === 'Enter' && adicionarPessoa()} />
                <button type="button" className="btn peq" onClick={adicionarPessoa}>Acrescentar</button>
              </div>
            </div>
            <div className="campo">
              <label className="etq" htmlFor="vt">Viatura</label>
              <select id="vt" value={viatura} onChange={(e) => setViatura(e.target.value)}>
                <option value="">—</option>
                {ref.viaturas.filter((v) => v.ativa).map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
              </select>
            </div>
            <div className="campo">
              <label className="etq" htmlFor="nt">Notas para a equipa</label>
              <textarea id="nt" value={notas} onChange={(e) => setNotas(e.target.value)} />
            </div>
            {jardimEscolhido?.plano_url && <a href={jardimEscolhido.plano_url} target="_blank" rel="noreferrer">Plano de manutenção do jardim</a>}
          </section>

          <section className="cartao">
            <h2>Repetição</h2>
            <div className="chips">
              {FREQS.map(([k, t]) => <button key={k} type="button" className={'opcao' + (regra.freq === k ? ' on' : '')} onClick={() => muda('freq', k)}>{t}</button>)}
            </div>
            {regra.freq !== 'none' && (
              <div className="contador">
                <span>A cada</span>
                <button type="button" onClick={() => muda('n', Math.max(1, regra.n - 1))} aria-label="Menos">−</button>
                <b>{regra.n}</b>
                <button type="button" onClick={() => muda('n', Math.min(52, regra.n + 1))} aria-label="Mais">+</button>
                <span>{UNIDADE[regra.freq][regra.n === 1 ? 0 : 1]}</span>
              </div>
            )}
            {regra.freq === 'weekly' && (
              <div className="campo">
                <span className="etq">Em que dias</span>
                <div className="chips">
                  {DIAS_CURTOS.map((d, i) => <button key={d} type="button" className={'opcao' + (regra.dias[i] ? ' on' : '')} onClick={() => { const x = regra.dias.slice(); x[i] = !x[i]; muda('dias', x); }}>{d}</button>)}
                </div>
              </div>
            )}
            {regra.freq === 'monthly' && inicio && (
              <div className="chips">
                <button type="button" className={'opcao' + (regra.mensal === 'dia' ? ' on' : '')} onClick={() => muda('mensal', 'dia')}>No dia {inicio.getUTCDate()}</button>
                <button type="button" className={'opcao' + (regra.mensal === 'posicao' ? ' on' : '')} onClick={() => muda('mensal', 'posicao')}>Na mesma semana e dia ({DIAS_CURTOS[diaSemana(inicio)]})</button>
              </div>
            )}
            {regra.freq !== 'none' && (
              <div className="campo">
                <span className="etq">Termina</span>
                <div className="chips" style={{ alignItems: 'center' }}>
                  <button type="button" className={'opcao' + (regra.fim === 'nunca' ? ' on' : '')} onClick={() => muda('fim', 'nunca')}>Nunca</button>
                  <button type="button" className={'opcao' + (regra.fim === 'ate' ? ' on' : '')} onClick={() => setRegra({ ...regra, fim: 'ate', ate: regra.ate || somaDias(deLocal(data), 180) })}>Numa data</button>
                  {regra.fim === 'ate' && <input type="date" value={regra.ate ? isoDia(regra.ate) : ''} onChange={(e) => muda('ate', deLocal(e.target.value))} style={{ minHeight: 42, padding: '0 10px', border: '1px solid var(--borda)', borderRadius: 10 }} />}
                  <button type="button" className={'opcao' + (regra.fim === 'vezes' ? ' on' : '')} onClick={() => muda('fim', 'vezes')}>Após N visitas</button>
                  {regra.fim === 'vezes' && <input type="number" min="1" max="500" value={regra.vezes} onChange={(e) => muda('vezes', Math.max(1, parseInt(e.target.value || '1', 10)))} style={{ width: 80, minHeight: 42, padding: '0 10px', border: '1px solid var(--borda)', borderRadius: 10 }} />}
                </div>
              </div>
            )}
            {inicio && <div className="resumo">{resumoRegra(regra, inicio)}<div style={{ fontWeight: 400, fontSize: 12, color: 'var(--grafite)', marginTop: 4 }}>Regra: {rrule || 'sem repetição'}</div></div>}
            <div className="campo">
              <span className="etq">Próximas visitas</span>
              <ol className="datas">
                {previa.map((p) => (
                  <li key={isoDia(p.data)} className={p.feriado ? 'fer' : ''}>
                    {dataLonga(p.data)}{p.feriado ? ' · ' + (ref.feriadoNome[p.feriado] || 'feriado') + ' — ver nos Alertas' : ''}
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </div>

        {jardimEscolhido && (
          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2>Indicações para {jardimEscolhido.nome}</h2>
            <span className="mudo" style={{ marginTop: -4 }}>Cada indicação pode ser só para um dia, ficar até estar feita, ou repetir-se em todas as visitas.</span>
            <ListaIndicacoes jardimId={jardimEscolhido.id} compacta soAbertas dia={ocorrencia ? isoDia(ocorrencia.inicio) : undefined} />
          </section>
        )}

        {erro && <div className="erro-caixa" role="alert">{erro}</div>}
        {mover && <div className="aviso-caixa">A visita foi arrastada para {dataLonga(deLocal(data))} às {hIni}{mover.equipa_id !== undefined && mover.equipa_id !== orig.equipa_id ? ', equipa ' + (ref.equipa[equipa]?.nome || 'sem equipa') : ''}. Confirma ou ajusta antes de guardar.</div>}
        <div className="acoes" style={{ justifyContent: 'flex-end' }}>
          {serie && <button className="btn perigo" onClick={cancelarVisita} disabled={a}>Cancelar visita…</button>}
          {jardimEscolhido && <button className="btn" onClick={() => setAvaliar(true)} disabled={a} title="Formulário de avaliação do jardim (diretor de manutenções)">{avaliada ? '✓ Avaliado' : 'Avaliar jardim…'}</button>}
          {aoCopiar && jardimNome.trim() && <button className="btn" onClick={copiar} disabled={a} title="Abre uma visita nova com o mesmo jardim, equipa, pessoas e horário">Copiar para outro dia…</button>}
          <button className="btn" onClick={() => aoFechar(false)} disabled={a}>Voltar</button>
          <button className="btn prim" onClick={guardar} disabled={a}>{a ? 'A guardar…' : 'Guardar'}</button>
        </div>
      </div>

      {avaliar && <EditorAvaliacao jardimId={jardimEscolhido.id} avaliacao={null} aoFechar={(ok) => { setAvaliar(false); if (ok) setAvaliada(true); }} />}
      {ambito && (
        <div className="veu" style={{ alignItems: 'center' }}>
          <div className="janela peq" role="dialog" aria-modal="true">
            <h2>{ambito.acao === 'cancelar' ? 'Cancelar visita' : 'Esta visita faz parte de uma série'}</h2>
            {ambito.simples ? (
              <p className="mudo">A visita de {ocorrencia && dataLonga(deLocal(ocorrencia.data_original))} deixa de aparecer no planeamento.</p>
            ) : (
              <>
                <p className="mudo" style={{ margin: 0 }}>A que visitas se aplica?</p>
                {[
                  ['one', 'Só esta visita', `${dataLonga(deLocal(ocorrencia.data_original))}; as outras ficam como estavam.`],
                  ['following', 'Esta e as seguintes', 'A partir desta data. As anteriores não mudam.'],
                  ['all', 'Todas as visitas da série', 'Inclui as anteriores que ainda não têm registo.'],
                ].map(([k, t, d]) => (
                  <button key={k} className={'ambito' + (escolha === k ? ' on' : '')} onClick={() => setEscolha(k)}><strong>{t}</strong><small>{d}</small></button>
                ))}
                {ambito.acao === 'guardar' && escolha === 'one' && regraMudou && <div className="pilula aviso" style={{ padding: 10 }}>Mudaste a repetição: em “só esta visita” a repetição não é alterada.</div>}
              </>
            )}
            {erro && <div className="erro-caixa">{erro}</div>}
            <div className="acoes" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setAmbito(null)} disabled={a}>Voltar</button>
              <button className={'btn ' + (ambito.acao === 'cancelar' ? 'perigo' : 'prim')} disabled={a} onClick={() => executar(ambito.acao, ambito.simples ? 'all' : escolha)}>
                {a ? 'Aguarda…' : ambito.acao === 'cancelar' ? 'Cancelar visita' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
