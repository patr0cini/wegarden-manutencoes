import React, { useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';

export default function Clientes() {
  const ref = useReferencias();
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState(null);
  const [novo, setNovo] = useState('');
  const [edit, setEdit] = useState(null);

  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const jardinsDe = (id) => ref.jardins.filter((j) => j.cliente_id === id);
  const lista = ref.clientes.filter((c) => !q || norm(c.nome).includes(norm(q)) || jardinsDe(c.id).some((j) => norm(j.nome).includes(norm(q))));

  async function acao(f, ok) {
    setMsg(null);
    try { const { error } = await f(); if (error) throw error; await ref.recarregar(); setMsg({ ok }); return true; } catch (e) { setMsg({ erro: mensagemErro(e) }); return false; }
  }

  async function guardar() {
    const nome = edit.nome.trim();
    if (!nome) { setMsg({ erro: 'O nome não pode ficar vazio.' }); return; }
    const ok = await acao(() => supabase.from('mnt_clientes').update({ nome, nif: edit.nif.trim() || null, contacto: edit.contacto.trim() || null, notas: edit.notas.trim() || null }).eq('id', edit.id), `Cliente ${nome} guardado.`);
    if (ok) setEdit(null);
  }

  function apagar(c) {
    const js = jardinsDe(c.id);
    const aviso = js.length ? `\n\nOs jardins ${js.map((j) => j.nome).join(', ')} ficam sem cliente (não são apagados).` : '';
    if (!window.confirm(`Apagar o cliente ${c.nome}?${aviso}`)) return;
    acao(() => supabase.from('mnt_clientes').delete().eq('id', c.id), `Cliente ${c.nome} apagado.`);
  }

  return (
    <>
      <div className="acoes">
        <input className="btn" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar cliente ou jardim…" aria-label="Procurar" style={{ minWidth: 260, fontWeight: 400 }} />
        <input className="btn" value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Nome do novo cliente" aria-label="Novo cliente" style={{ fontWeight: 400 }} />
        <button className="btn" onClick={() => novo.trim() && acao(() => supabase.from('mnt_clientes').insert({ nome: novo.trim() }), `Cliente ${novo.trim()} criado.`).then((ok) => ok && setNovo(''))}>Criar cliente</button>
      </div>
      {msg?.ok && <div className="ok-caixa" role="status">{msg.ok}</div>}
      {msg?.erro && <div className="erro-caixa" role="alert">{msg.erro}</div>}
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Cliente</th><th>Jardins</th><th>NIF</th><th>Contacto</th><th></th></tr></thead>
          <tbody>
            {lista.map((c) => {
              const js = jardinsDe(c.id);
              return (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.nome}</td>
                  <td>{js.length ? js.map((j, i) => <React.Fragment key={j.id}>{i ? ', ' : ''}<a href={'#/jardins/' + j.id}>{j.nome}</a></React.Fragment>) : <span className="mudo">sem jardins</span>}</td>
                  <td className="mudo">{c.nif || ''}</td>
                  <td className="mudo">{c.contacto || ''}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn peq" onClick={() => setEdit({ id: c.id, nome: c.nome, nif: c.nif || '', contacto: c.contacto || '', notas: c.notas || '' })}>Editar</button>{' '}
                    <button className="btn peq perigo" onClick={() => apagar(c)}>Apagar</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && (
        <div className="veu" style={{ alignItems: 'center' }}>
          <div className="janela peq" role="dialog" aria-modal="true">
            <h2>Cliente</h2>
            <div className="campo"><label className="etq" htmlFor="cn">Nome</label><input id="cn" value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} /></div>
            <div className="linha2">
              <div className="campo"><label className="etq" htmlFor="ci">NIF</label><input id="ci" value={edit.nif} onChange={(e) => setEdit({ ...edit, nif: e.target.value })} /></div>
              <div className="campo"><label className="etq" htmlFor="cc">Contacto</label><input id="cc" value={edit.contacto} onChange={(e) => setEdit({ ...edit, contacto: e.target.value })} /></div>
            </div>
            <div className="campo"><label className="etq" htmlFor="co">Notas</label><textarea id="co" value={edit.notas} onChange={(e) => setEdit({ ...edit, notas: e.target.value })} /></div>
            {msg?.erro && <div className="erro-caixa">{msg.erro}</div>}
            <div className="acoes" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => { setEdit(null); setMsg(null); }}>Cancelar</button>
              <button className="btn prim" onClick={guardar}>Guardar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
