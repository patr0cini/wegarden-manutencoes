import React, { useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { useRota } from '../lib/rota.js';
import Pessoas from './Pessoas.jsx';
import Ferias from './Ferias.jsx';

const SEPARADORES = [['', 'Equipas e links'], ['pessoas', 'Pessoas'], ['ferias', 'Férias e ausências']];

export default function Equipas() {
  const ref = useReferencias();
  const rota = useRota();
  const sep = rota.split('/')[2] || '';
  const n = ref.pessoas.filter((p) => p.ativa).length;
  return (
    <>
      <div className="topo">
        <div><div className="sobre">{ref.equipas.filter((e) => e.ativa).length} equipas · {n} pessoas</div><h1>Equipas, pessoas e férias</h1></div>
      </div>
      <div className="segmentos" role="tablist" aria-label="Separadores" style={{ alignSelf: 'flex-start' }}>
        {SEPARADORES.map(([k, t]) => <a key={k} role="tab" aria-selected={sep === k} className={sep === k ? 'on' : ''} href={'#/equipas' + (k ? '/' + k : '')}>{t}</a>)}
      </div>
      {sep === 'pessoas' ? <Pessoas /> : sep === 'ferias' ? <Ferias /> : <EquipasLinks />}
    </>
  );
}

function EquipasLinks() {
  const ref = useReferencias();
  const [msg, setMsg] = useState(null);
  const [novaPessoa, setNovaPessoa] = useState({});
  const [novaViatura, setNovaViatura] = useState('');

  const link = (e) => `${window.location.origin}${window.location.pathname}#/e/${e.link_token}`;

  async function acao(f, ok) {
    setMsg(null);
    try { await f(); await ref.recarregar(); if (ok) setMsg({ ok }); } catch (e) { setMsg({ erro: mensagemErro(e) }); }
  }
  const chk = ({ error }) => { if (error) throw error; };
  const [novaEquipa, setNovaEquipa] = useState('');

  async function usada(tabela, campo, id) {
    const { count, error } = await supabase.from(tabela).select('id', { count: 'exact', head: true }).eq(campo, id);
    if (error) throw error;
    return count > 0;
  }

  function apagarEquipa(e) {
    if (!window.confirm(`Apagar a equipa ${e.nome}?\n\nAs visitas planeadas desta equipa ficam "Sem equipa" e o link deixa de funcionar.`)) return;
    acao(async () => {
      if (await usada('mnt_registos', 'equipa_id', e.id)) {
        chk(await supabase.from('mnt_equipas').update({ ativa: false, link_ativo: false }).eq('id', e.id));
        throw new Error(`A equipa ${e.nome} já tem visitas registadas, por isso não foi apagada: ficou desativada (sai do planeamento e o link deixa de funcionar). Pode ser reativada.`);
      }
      await supabase.from('mnt_pessoas').update({ equipa_id: null }).eq('equipa_id', e.id);
      chk(await supabase.from('mnt_equipas').delete().eq('id', e.id));
    }, `Equipa ${e.nome} apagada.`);
  }

  function escolherChefe(e, valor) {
    acao(async () => {
      let id = valor || null;
      let nome = null;
      if (valor === '__novo') {
        nome = (window.prompt(`Nome do chefe da equipa ${e.nome}`) || '').trim();
        if (!nome) return;
        const existe = ref.pessoas.find((p) => p.nome.toLowerCase() === nome.toLowerCase());
        if (existe) id = existe.id;
        else {
          const { data, error } = await supabase.from('mnt_pessoas').insert({ nome, equipa_id: e.id }).select().single();
          if (error) throw error;
          id = data.id;
        }
      }
      if (id) {
        const p = ref.pessoas.find((x) => x.id === id);
        nome = nome || p?.nome;
        chk(await supabase.from('mnt_pessoas').update({ equipa_id: e.id, ativa: true }).eq('id', id));
      }
      chk(await supabase.from('mnt_equipas').update({ chefe_id: id, chefe: id ? nome : null }).eq('id', e.id));
    }, 'Chefe de equipa guardado.');
  }

  function mudarNomePessoa(p) {
    const nome = window.prompt('Nome da pessoa', p.nome);
    if (!nome || nome.trim() === p.nome) return;
    acao(async () => {
      chk(await supabase.from('mnt_pessoas').update({ nome: nome.trim() }).eq('id', p.id));
      await supabase.from('mnt_equipas').update({ chefe: nome.trim() }).eq('chefe_id', p.id);
    }, 'Nome alterado.');
  }

  function apagarPessoa(p) {
    if (!window.confirm(`Apagar ${p.nome}?`)) return;
    acao(async () => {
      if (await usada('mnt_registo_pessoas', 'pessoa_id', p.id)) {
        chk(await supabase.from('mnt_pessoas').update({ ativa: false }).eq('id', p.id));
        return;
      }
      chk(await supabase.from('mnt_pessoas').delete().eq('id', p.id));
    }, `${p.nome} retirado da lista. Se já tinha horas registadas, essas horas mantêm-se no histórico.`);
  }

  async function copiar(e) {
    try { await navigator.clipboard.writeText(link(e)); setMsg({ ok: `Link da equipa ${e.nome} copiado.` }); } catch { setMsg({ erro: 'Não foi possível copiar. Seleciona o link e copia à mão.' }); }
  }

  return (
    <>
      <p className="mudo" style={{ margin: 0 }}>Cada chefe de equipa abre o link da sua equipa no telemóvel, sem palavra-passe. O link só mostra o plano e os registos dessa equipa. Se um link sair da equipa, gera um novo: o antigo deixa de funcionar.</p>
      {msg?.ok && <div className="ok-caixa" role="status">{msg.ok}</div>}
      {msg?.erro && <div className="erro-caixa" role="alert">{msg.erro}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
        {ref.equipas.map((e) => {
          const pessoas = ref.pessoas.filter((p) => (p.equipa_id === e.id || (p.equipas_extra || []).includes(e.id)) && p.ativa);
          return (
            <section key={e.id} className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10, opacity: e.ativa ? 1 : 0.6 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <input type="color" value={e.cor} aria-label={'Cor da equipa ' + e.nome} onChange={(ev) => acao(async () => chk(await supabase.from('mnt_equipas').update({ cor: ev.target.value }).eq('id', e.id)))} style={{ width: 32, height: 32, border: 0, padding: 0, background: 'none' }} />
                <input defaultValue={e.nome} aria-label="Nome da equipa" className="nome-equipa"
                  onBlur={(ev) => { const n = ev.target.value.trim(); if (n && n !== e.nome) acao(async () => chk(await supabase.from('mnt_equipas').update({ nome: n }).eq('id', e.id)), 'Nome da equipa alterado.'); }} />
                {!e.ativa && <button className="btn peq" onClick={() => acao(async () => chk(await supabase.from('mnt_equipas').update({ ativa: true, link_ativo: true }).eq('id', e.id)), `Equipa ${e.nome} reativada.`)}>Reativar</button>}
                <button className="btn peq perigo" onClick={() => apagarEquipa(e)} aria-label={'Apagar a equipa ' + e.nome}>Apagar</button>
                {!e.link_ativo && <span className="pilula erro">link desligado</span>}
              </div>
              <div className="campo">
                <label className="etq" htmlFor={'ch' + e.id}>Chefe de equipa</label>
                <select id={'ch' + e.id} value={e.chefe_id || ''} onChange={(ev) => escolherChefe(e, ev.target.value)}>
                  <option value="">— sem chefe —</option>
                  {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                  <option value="__novo">+ Outra pessoa…</option>
                </select>
                <span className="mudo" style={{ fontSize: 13 }}>O chefe faz parte da equipa e aparece já marcado em cada registo de visita.</span>
              </div>
              <div className="campo">
                <span className="etq">Link da equipa</span>
                <input readOnly value={link(e)} onFocus={(ev) => ev.target.select()} style={{ fontSize: 13 }} />
                <div className="acoes">
                  <button className="btn peq" onClick={() => copiar(e)}>Copiar</button>
                  <a className="btn peq" href={link(e)} target="_blank" rel="noreferrer">Abrir</a>
                  <button className="btn peq" onClick={() => window.confirm(`Gerar um link novo para a equipa ${e.nome}? O link atual deixa de funcionar.`) && acao(async () => chk(await supabase.rpc('mnt_novo_link', { p_equipa: e.id })), 'Link novo gerado. Envia-o ao chefe de equipa.')}>Gerar novo</button>
                  <button className="btn peq" onClick={() => acao(async () => chk(await supabase.from('mnt_equipas').update({ link_ativo: !e.link_ativo }).eq('id', e.id)))}>{e.link_ativo ? 'Desligar' : 'Ligar'}</button>
                </div>
              </div>
              <div className="campo">
                <span className="etq">Pessoas ({pessoas.length})</span>
                <div className="chips">
                  {pessoas.map((p) => (
                    <span key={p.id} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <button onClick={() => mudarNomePessoa(p)} title="Mudar o nome" style={{ border: 0, background: 'none', padding: 0, font: 'inherit', cursor: 'pointer', textDecoration: 'underline dotted' }}>{p.nome}</button>
                      <select aria-label={'Mudar ' + p.nome + ' de equipa'} value={p.equipa_id} onChange={(ev) => acao(async () => chk(await supabase.from('mnt_pessoas').update({ equipa_id: ev.target.value || null }).eq('id', p.id)))} style={{ border: 0, background: 'none', fontSize: 12, color: 'var(--grafite)' }}>
                        {ref.equipas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                        <option value="">sem equipa</option>
                      </select>
                      <button aria-label={'Retirar ' + p.nome} onClick={() => apagarPessoa(p)} style={{ border: 0, background: 'none', color: 'var(--erro)' }}>×</button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input value={novaPessoa[e.id] || ''} onChange={(ev) => setNovaPessoa({ ...novaPessoa, [e.id]: ev.target.value })} placeholder="Nome da pessoa" aria-label={'Nova pessoa na equipa ' + e.nome} style={{ flex: 1, minHeight: 40, padding: '0 12px', border: '1px solid var(--borda)', borderRadius: 10 }} />
                  <button className="btn peq" onClick={() => (novaPessoa[e.id] || '').trim() && acao(async () => { chk(await supabase.from('mnt_pessoas').insert({ nome: novaPessoa[e.id].trim(), equipa_id: e.id })); setNovaPessoa({ ...novaPessoa, [e.id]: '' }); })}>Acrescentar</button>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <section className="cartao" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 style={{ marginRight: 8 }}>Nova equipa</h2>
        <input value={novaEquipa} onChange={(ev) => setNovaEquipa(ev.target.value)} placeholder="Nome (ex.: Cinzenta)" aria-label="Nome da nova equipa" style={{ minHeight: 40, padding: '0 12px', border: '1px solid var(--borda)', borderRadius: 10 }} />
        <button className="btn peq" onClick={() => novaEquipa.trim() && acao(async () => { chk(await supabase.from('mnt_equipas').insert({ nome: novaEquipa.trim(), ordem: ref.equipas.length + 1 })); setNovaEquipa(''); }, 'Equipa criada; o link já está disponível.')}>Criar equipa</button>
      </section>

      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2>Viaturas</h2>
        <div className="chips">
          {ref.viaturas.filter((v) => v.ativa).map((v) => (
            <span key={v.id} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><button onClick={() => { const n = window.prompt('Nome da viatura', v.nome); if (n && n.trim() !== v.nome) acao(async () => chk(await supabase.from('mnt_viaturas').update({ nome: n.trim() }).eq('id', v.id)), 'Viatura alterada.'); }} title="Mudar o nome" style={{ border: 0, background: 'none', padding: 0, font: 'inherit', cursor: 'pointer', textDecoration: 'underline dotted' }}>{v.nome}</button>
              <button aria-label={'Retirar ' + v.nome} onClick={() => window.confirm(`Retirar a viatura ${v.nome}?`) && acao(async () => chk(await supabase.from('mnt_viaturas').update({ ativa: false }).eq('id', v.id)))} style={{ border: 0, background: 'none', color: 'var(--erro)' }}>×</button>
            </span>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, maxWidth: 480 }}>
          <input value={novaViatura} onChange={(ev) => setNovaViatura(ev.target.value)} placeholder="Ex.: Isuzu 82-FG-04" aria-label="Nova viatura" style={{ flex: 1, minHeight: 40, padding: '0 12px', border: '1px solid var(--borda)', borderRadius: 10 }} />
          <button className="btn peq" onClick={() => novaViatura.trim() && acao(async () => { chk(await supabase.from('mnt_viaturas').insert({ nome: novaViatura.trim() })); setNovaViatura(''); })}>Acrescentar</button>
        </div>
      </section>
    </>
  );
}
