import React, { useEffect, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';

const PAPEIS = [
  ['direcao', 'Direção', 'Tudo, incluindo gerir acessos. Na fase 2 vê avenças e lucros.'],
  ['escritorio', 'Escritório', 'Planeamento, jardins, registos. Na fase 2 vê avenças e faturação.'],
  ['diretor_manutencoes', 'Diretor de manutenções', 'Planeamento, equipas e histórico dos jardins. Nunca vê valores financeiros.'],
];

export default function Acessos() {
  const [perfis, setPerfis] = useState([]);
  const [convites, setConvites] = useState([]);
  const [f, setF] = useState({ email: '', nome: '', papel: 'escritorio' });
  const [msg, setMsg] = useState(null);

  async function carregar() {
    const [p, c] = await Promise.all([supabase.from('mnt_perfis').select('*').order('email'), supabase.from('mnt_convites').select('*').order('email')]);
    setPerfis(p.data || []);
    setConvites(c.data || []);
  }
  useEffect(() => { carregar(); }, []);

  async function convidar() {
    setMsg(null);
    const email = f.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setMsg({ erro: 'Email inválido.' }); return; }
    const { error } = await supabase.from('mnt_convites').upsert({ email, nome: f.nome.trim() || null, papel: f.papel });
    if (error) { setMsg({ erro: mensagemErro(error) }); return; }
    setF({ email: '', nome: '', papel: 'escritorio' });
    setMsg({ ok: `${email} pode entrar com a conta Microsoft.` });
    carregar();
  }

  async function mudarPapel(p, papel) {
    const { error } = await supabase.from('mnt_perfis').update({ papel }).eq('user_id', p.user_id);
    if (error) setMsg({ erro: mensagemErro(error) }); else carregar();
  }
  async function remover(tabela, chave, valor, quem) {
    if (!window.confirm(`Retirar o acesso de ${quem}?`)) return;
    const { error } = await supabase.from(tabela).delete().eq(chave, valor);
    // sem o convite, a pessoa não volta a ganhar acesso ao entrar
    if (!error) await supabase.from('mnt_convites').delete().eq('email', quem);
    if (error) setMsg({ erro: mensagemErro(error) }); else carregar();
  }

  const nomePapel = (k) => PAPEIS.find((p) => p[0] === k)?.[1] || k;
  const pendentes = convites.filter((c) => !perfis.some((p) => p.email === c.email));

  return (
    <>
      <div className="topo"><div><div className="sobre">Só a direção vê esta página</div><h1>Acessos</h1></div></div>
      <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2>Dar acesso</h2>
        <div className="linha3">
          <div className="campo"><label className="etq" htmlFor="ae">Email Microsoft</label><input id="ae" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="nome@wegarden.pt" /></div>
          <div className="campo"><label className="etq" htmlFor="an">Nome</label><input id="an" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></div>
          <div className="campo"><label className="etq" htmlFor="ap">Perfil</label><select id="ap" value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value })}>{PAPEIS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
        </div>
        <p className="mudo" style={{ margin: 0 }}>{PAPEIS.find((p) => p[0] === f.papel)[2]}</p>
        {msg?.ok && <div className="ok-caixa">{msg.ok}</div>}
        {msg?.erro && <div className="erro-caixa">{msg.erro}</div>}
        <div><button className="btn prim" onClick={convidar}>Dar acesso</button></div>
      </section>
      <section className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Pessoa</th><th>Perfil</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            {perfis.map((p) => (
              <tr key={p.user_id}>
                <td>{p.nome || '—'}<div className="mudo">{p.email}</div></td>
                <td><select value={p.papel} onChange={(e) => mudarPapel(p, e.target.value)} aria-label={'Perfil de ' + p.email}>{PAPEIS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></td>
                <td><span className="pilula">Ativo</span></td>
                <td><button className="btn peq perigo" onClick={() => remover('mnt_perfis', 'user_id', p.user_id, p.email)}>Retirar</button></td>
              </tr>
            ))}
            {pendentes.map((c) => (
              <tr key={c.email}>
                <td>{c.nome || '—'}<div className="mudo">{c.email}</div></td>
                <td>{nomePapel(c.papel)}</td>
                <td><span className="pilula aviso">Ainda não entrou</span></td>
                <td><button className="btn peq perigo" onClick={() => remover('mnt_convites', 'email', c.email, c.email)}>Retirar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
