import React, { useEffect, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { resumoRegra, lerRegra } from '../lib/recorrencia.js';
import { deLocal, hora, dataLonga, duracaoTexto } from '../lib/datas.js';
import EditorRegisto from '../componentes/EditorRegisto.jsx';
import { ListaIndicacoes } from '../componentes/ListaIndicacoes.jsx';
import { localizarJardim } from '../lib/geo.js';
import { urlFotoRegisto, momentoFoto } from '../lib/fotosRegisto.js';
import { ListaAvaliacoes } from '../componentes/Avaliacao.jsx';
import PlanoAnual from '../componentes/PlanoAnual.jsx';
import ListaHistorico from '../componentes/Historico.jsx';

export default function Jardim({ id }) {
  const ref = useReferencias();
  const j = ref.jardim[id];
  const [f, setF] = useState(() => j && { nome: j.nome, cliente: ref.cliente[j.cliente_id]?.nome || '', morada: j.morada || '', concelho: j.concelho || '', equipa_habitual_id: j.equipa_habitual_id || '', plano_url: j.plano_url || '', notas: j.notas || '' });
  const [series, setSeries] = useState([]);
  const [registos, setRegistos] = useState(null);
  const [msg, setMsg] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!j) return;
    supabase.from('mnt_intervencoes').select('*').eq('jardim_id', id).eq('ativa', true).order('inicio').then(({ data }) => setSeries(data || []));
    supabase.from('mnt_registos').select('*, mnt_registo_pessoas(*)').eq('jardim_id', id).order('data', { ascending: false }).limit(100).then(({ data }) => setRegistos(data || []));
  }, [id, versao]);

  if (!j) return <div className="mudo">Jardim não encontrado. <a href="#/jardins">Voltar à lista</a></div>;

  async function guardar() {
    setMsg(null);
    try {
      let clienteId = null;
      const nomeC = f.cliente.trim();
      if (nomeC) {
        const existe = ref.clientes.find((c) => c.nome.toLowerCase() === nomeC.toLowerCase());
        if (existe) clienteId = existe.id;
        else {
          const { data, error } = await supabase.from('mnt_clientes').insert({ nome: nomeC }).select().single();
          if (error) throw error;
          clienteId = data.id;
        }
      }
      const { error } = await supabase.from('mnt_jardins').update({
        nome: f.nome.trim(), cliente_id: clienteId, morada: f.morada.trim() || null, concelho: f.concelho.trim() || null, equipa_habitual_id: f.equipa_habitual_id || null,
        plano_url: f.plano_url.trim() || null, notas: f.notas.trim() || null,
      }).eq('id', id);
      if (error) throw error;
      let extra = '';
      if (f.morada.trim() && (f.morada.trim() !== (j.morada || '') || j.lat == null)) {
        const g = await localizarJardim({ ...j, concelho: f.concelho.trim() || null }, f.morada.trim());
        if (g) { extra = ' Localizada no mapa' + (g.concelho ? ` (concelho: ${g.concelho})` : '') + '.'; if (g.concelho) setF((x) => ({ ...x, concelho: g.concelho })); }
        else extra = ' Não foi possível encontrar a morada no mapa; confirma-a.';
      }
      await ref.recarregar();
      setMsg({ ok: 'Ficha guardada.' + extra });
    } catch (e) { setMsg({ erro: mensagemErro(e) }); }
  }

  const horasTotal = (r) => (r.mnt_registo_pessoas || []).reduce((s, p) => s + Number(p.horas), 0);
  const nomePessoa = (p) => p.nome_livre || ref.pessoa[p.pessoa_id]?.nome || '?';

  return (
    <>
      <div className="topo">
        <div><div className="sobre"><a href="#/jardins">Clientes e jardins</a> › Ficha</div><h1>{j.nome}</h1></div>
        <div className="acoes"><a className="btn" href={'#/relatorio/' + id}>Relatório mensal para o cliente</a></div>
      </div>
      <div className="colunas" style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <section className="cartao" style={{ flex: '1 1 360px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2>Ficha</h2>
          <div className="campo"><label className="etq" htmlFor="fn">Nome do jardim</label><input id="fn" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></div>
          <div className="campo">
            <label className="etq" htmlFor="fc">Cliente</label>
            <input id="fc" list="lista-clientes" value={f.cliente} onChange={(e) => setF({ ...f, cliente: e.target.value })} />
            <datalist id="lista-clientes">{ref.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
            <span className="mudo">Vários jardins podem ter o mesmo cliente (ex.: ASC, Lda.).</span>
          </div>
          <div className="campo"><label className="etq" htmlFor="fm">Morada</label><input id="fm" value={f.morada} onChange={(e) => setF({ ...f, morada: e.target.value })} />
            {j.lat != null && <span className="mudo">Localizado no mapa · <a href={`https://www.google.com/maps/search/?api=1&query=${j.lat},${j.lng}`} target="_blank" rel="noreferrer">ver</a></span>}</div>
          <div className="campo">
            <label className="etq" htmlFor="fz">Concelho</label>
            <input id="fz" list="lista-concelhos" value={f.concelho} onChange={(e) => setF({ ...f, concelho: e.target.value })} placeholder="Preenche-se sozinho a partir da morada" />
            <datalist id="lista-concelhos">{[...new Set([...ref.feriados.map((x) => x.concelho), ...ref.jardins.map((x) => x.concelho)].filter(Boolean))].sort().map((c) => <option key={c} value={c} />)}</datalist>
            <span className="mudo">Serve para os feriados municipais: só contam para os jardins do concelho.</span>
          </div>
          <div className="campo">
            <label className="etq" htmlFor="fe">Equipa habitual</label>
            <select id="fe" value={f.equipa_habitual_id} onChange={(e) => setF({ ...f, equipa_habitual_id: e.target.value })}>
              <option value="">—</option>
              {ref.equipas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
            </select>
          </div>
          <div className="campo"><label className="etq" htmlFor="fp">Link do plano de manutenção</label><input id="fp" value={f.plano_url} onChange={(e) => setF({ ...f, plano_url: e.target.value })} placeholder="https://…" /></div>
          <div className="campo"><label className="etq" htmlFor="fo">Notas do jardim</label><textarea id="fo" value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} /></div>
          {msg?.ok && <div className="ok-caixa">{msg.ok}</div>}
          {msg?.erro && <div className="erro-caixa">{msg.erro}</div>}
          <div><button className="btn prim" onClick={guardar}>Guardar ficha</button></div>
        </section>

        <div style={{ flex: '2 1 480px', display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2>Visitas planeadas</h2>
            {!series.length && <p className="mudo" style={{ margin: 0 }}>Sem visitas planeadas.</p>}
            {series.map((s) => {
              const ini = deLocal(s.inicio);
              const e = ref.equipa[s.equipa_id];
              return (
                <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <span className="pilula" style={{ background: e?.cor, color: '#fff' }}>{e?.nome || 'Sem equipa'}</span>
                  <strong>{resumoRegra(lerRegra(s.rrule, ini), ini)}</strong>
                  <span className="mudo">{hora(ini)} · {duracaoTexto(s.duracao_min)}{s.rrule ? '' : ' · ' + dataLonga(ini)}</span>
                </div>
              );
            })}
          </section>
          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2>Indicações às equipas</h2>
            <ListaIndicacoes jardimId={id} compacta />
          </section>
          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <ListaAvaliacoes jardimId={id} />
          </section>
          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <PlanoAnual jardimId={id} />
          </section>
          <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2>Histórico de visitas</h2>
            {registos === null && <p className="mudo">A carregar…</p>}
            {registos && !registos.length && <p className="mudo" style={{ margin: 0 }}>Ainda não há visitas registadas na plataforma.</p>}
            {registos && registos.map((r) => (
              <div key={r.id} style={{ padding: 12, border: '1px solid var(--linha)', borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={{ fontWeight: 700 }}>{dataLonga(deLocal(r.data))} · Equipa {ref.equipa[r.equipa_id]?.nome || '—'}</span><button className="btn peq" onClick={() => setAberto(r)}>Editar</button></div>
                <div className="mudo">
                  {(r.mnt_registo_pessoas || []).map((p) => `${nomePessoa(p)} ${Number(p.horas).toLocaleString('pt-PT')}h`).join(', ')}
                  {' · '}{horasTotal(r).toLocaleString('pt-PT')}h no total
                  {r.hora_inicio ? ` · ${r.hora_inicio.slice(0, 5)}–${(r.hora_fim || '').slice(0, 5)}` : ''}
                </div>
                {r.trabalhos?.length > 0 && <div style={{ fontSize: 14 }}>{r.trabalhos.join(', ')}</div>}
                {r.notas && <div style={{ fontSize: 14 }}>{r.notas}</div>}
                {r.fotos?.length > 0 && <div className="fotos-linha">{r.fotos.map((c) => <a key={c} href={urlFotoRegisto(c)} target="_blank" rel="noreferrer" title={momentoFoto(c)}><img src={urlFotoRegisto(c)} alt={'Fotografia ' + momentoFoto(c)} loading="lazy" /></a>)}</div>}
              </div>
            ))}
          </section>
        </div>
      </div>
      <details className="cartao" style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Histórico de alterações deste jardim</summary>
        <div style={{ marginTop: 10 }}><ListaHistorico jardimId={id} limite={30} /></div>
      </details>
      {aberto && <EditorRegisto registo={aberto} aoFechar={(mudou) => { setAberto(null); if (mudou) setVersao(versao + 1); }} />}
    </>
  );
}
