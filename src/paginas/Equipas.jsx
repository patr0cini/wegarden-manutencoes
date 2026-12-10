import React, { useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';

export default function Equipas() {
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

  async function copiar(e) {
    try { await navigator.clipboard.writeText(link(e)); setMsg({ ok: `Link da equipa ${e.nome} copiado.` }); } catch { setMsg({ erro: 'Não foi possível copiar. Seleciona o link e copia à mão.' }); }
  }

  return (
    <>
      <div className="topo">
        <div><div className="sobre">{ref.equipas.length} equipas</div><h1>Equipas e links</h1></div>
      </div>
      <p className="mudo" style={{ margin: 0 }}>Cada chefe de equipa abre o link da sua equipa no telemóvel, sem palavra-passe. O link só mostra o plano e os registos dessa equipa. Se um link sair da equipa, gera um novo: o antigo deixa de funcionar.</p>
      {msg?.ok && <div className="ok-caixa" role="status">{msg.ok}</div>}
      {msg?.erro && <div className="erro-caixa" role="alert">{msg.erro}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
        {ref.equipas.map((e) => {
          const pessoas = ref.pessoas.filter((p) => p.equipa_id === e.id && p.ativa);
          return (
            <section key={e.id} className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10, opacity: e.ativa ? 1 : 0.6 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <input type="color" value={e.cor} aria-label={'Cor da equipa ' + e.nome} onChange={(ev) => acao(async () => chk(await supabase.from('mnt_equipas').update({ cor: ev.target.value }).eq('id', e.id)))} style={{ width: 32, height: 32, border: 0, padding: 0, background: 'none' }} />
                <h2 style={{ flex: 1 }}>Equipa {e.nome}</h2>
                {!e.link_ativo && <span className="pilula erro">link desligado</span>}
              </div>
              <div className="campo">
                <label className="etq" htmlFor={'ch' + e.id}>Chefe de equipa</label>
                <input id={'ch' + e.id} defaultValue={e.chefe || ''} onBlur={(ev) => ev.target.value !== (e.chefe || '') && acao(async () => chk(await supabase.from('mnt_equipas').update({ chefe: ev.target.value.trim() || null }).eq('id', e.id)), 'Chefe guardado.')} />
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
                      {p.nome}
                      <select aria-label={'Mudar ' + p.nome + ' de equipa'} value={p.equipa_id} onChange={(ev) => acao(async () => chk(await supabase.from('mnt_pessoas').update({ equipa_id: ev.target.value || null }).eq('id', p.id)))} style={{ border: 0, background: 'none', fontSize: 12, color: 'var(--grafite)' }}>
                        {ref.equipas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                        <option value="">sem equipa</option>
                      </select>
                      <button aria-label={'Retirar ' + p.nome} onClick={() => window.confirm(`Retirar ${p.nome} da lista de pessoas ativas?`) && acao(async () => chk(await supabase.from('mnt_pessoas').update({ ativa: false }).eq('id', p.id)))} style={{ border: 0, background: 'none', color: 'var(--erro)' }}>×</button>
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

      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2>Viaturas</h2>
        <div className="chips">
          {ref.viaturas.filter((v) => v.ativa).map((v) => (
            <span key={v.id} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{v.nome}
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
