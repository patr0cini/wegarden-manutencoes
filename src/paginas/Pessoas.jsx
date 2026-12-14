import React, { useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, dataCurta, deLocal } from '../lib/datas.js';
import { TIPOS_AUSENCIA, equipasDe } from '../lib/ausencias.js';

// Separador "Pessoas": todos os trabalhadores e as equipas de cada um
export default function Pessoas() {
  const ref = useReferencias();
  const [procura, setProcura] = useState('');
  const [equipa, setEquipa] = useState('');
  const [inativos, setInativos] = useState(false);
  const [aberta, setAberta] = useState(null); // pessoa | { nova: true }
  const [msg, setMsg] = useState(null);
  const hoje = isoDia(hojeLisboa());

  const chefeDe = Object.fromEntries(ref.equipas.filter((e) => e.chefe_id).map((e) => [e.chefe_id, e]));
  const proxima = (p) => ref.ausencias.filter((a) => a.pessoa_id === p.id && a.ate >= hoje).sort((a, b) => (a.de < b.de ? -1 : 1))[0];
  const lista = ref.pessoas
    .filter((p) => inativos || p.ativa)
    .filter((p) => !equipa || (equipa === 'sem' ? !equipasDe(p).length : equipasDe(p).includes(equipa)))
    .filter((p) => !procura.trim() || p.nome.toLowerCase().includes(procura.trim().toLowerCase()))
    .sort((a, b) => (ref.equipa[a.equipa_id]?.ordem ?? 99) - (ref.equipa[b.equipa_id]?.ordem ?? 99) || a.nome.localeCompare(b.nome));

  return (
    <>
      <div className="acoes" style={{ justifyContent: 'space-between' }}>
        <div className="acoes">
          <input className="btn" value={procura} onChange={(e) => setProcura(e.target.value)} placeholder="Procurar pessoa…" aria-label="Procurar pessoa" style={{ fontWeight: 400, minWidth: 200 }} />
          <select className="btn" value={equipa} onChange={(e) => setEquipa(e.target.value)} aria-label="Equipa">
            <option value="">Todas as equipas</option>
            {ref.equipas.filter((e) => e.ativa).map((e) => <option key={e.id} value={e.id}>Equipa {e.nome}</option>)}
            <option value="sem">Sem equipa</option>
          </select>
          <label className="mudo" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar inativos</label>
        </div>
        <button className="btn prim" onClick={() => setAberta({ nova: true })}>+ Trabalhador</button>
      </div>
      {msg && <div className="ok-caixa" role="status">{msg}</div>}
      <div className="cartao" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="t">
          <thead><tr><th>Nome</th><th>Equipa</th><th>Também trabalha em</th><th>Telefone</th><th>Próxima ausência</th><th></th></tr></thead>
          <tbody>
            {lista.map((p) => {
              const e = ref.equipa[p.equipa_id];
              const a = proxima(p);
              return (
                <tr key={p.id} style={{ opacity: p.ativa ? 1 : 0.55 }}>
                  <td><strong>{p.nome}</strong>{chefeDe[p.id] && <span className="pilula" style={{ marginLeft: 6 }}>chefe {chefeDe[p.id].nome}</span>}{!p.ativa && <span className="pilula aviso" style={{ marginLeft: 6 }}>inativo</span>}</td>
                  <td>{e ? <span className="eq-nome"><span className="q" style={{ background: e.cor }} />{e.nome}</span> : <span className="mudo">—</span>}</td>
                  <td>{(p.equipas_extra || []).map((id) => ref.equipa[id]).filter(Boolean).map((x) => <span key={x.id} className="eq-nome" style={{ marginRight: 10 }}><span className="q" style={{ background: x.cor }} />{x.nome}</span>)}</td>
                  <td>{p.telefone ? <a href={'tel:' + p.telefone.replace(/\s/g, '')}>{p.telefone}</a> : ''}</td>
                  <td>{a ? <span className={a.de <= hoje ? 'pilula aviso' : ''}>{TIPOS_AUSENCIA[a.tipo]} {a.de === a.ate ? dataCurta(deLocal(a.de)) : `${dataCurta(deLocal(a.de))} a ${dataCurta(deLocal(a.ate))}`}{a.de <= hoje ? ' (agora)' : ''}</span> : ''}</td>
                  <td><button className="btn peq" onClick={() => setAberta(p)}>Editar</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!lista.length && <p className="mudo" style={{ padding: 16, margin: 0 }}>Ninguém com estes filtros.</p>}
      </div>
      {aberta && <EditorPessoa pessoa={aberta.nova ? null : aberta} aoFechar={(texto) => { setAberta(null); if (texto) setMsg(texto); }} />}
    </>
  );
}

function EditorPessoa({ pessoa, aoFechar }) {
  const ref = useReferencias();
  const nova = !pessoa;
  const [nome, setNome] = useState(pessoa?.nome || '');
  const [equipa, setEquipa] = useState(pessoa?.equipa_id || '');
  const [extra, setExtra] = useState(pessoa?.equipas_extra || []);
  const [telefone, setTelefone] = useState(pessoa?.telefone || '');
  const [notas, setNotas] = useState(pessoa?.notas || '');
  const [ativa, setAtiva] = useState(pessoa ? pessoa.ativa : true);
  const [a, setA] = useState(false);
  const [erro, setErro] = useState(null);
  const equipas = ref.equipas.filter((e) => e.ativa || e.id === equipa);

  async function guardar() {
    setErro(null);
    if (!nome.trim()) { setErro('Escreve o nome.'); return; }
    const repetido = ref.pessoas.find((p) => p.id !== pessoa?.id && p.nome.trim().toLowerCase() === nome.trim().toLowerCase());
    if (repetido && !window.confirm(`Já existe alguém chamado ${repetido.nome}. Guardar mesmo assim?`)) return;
    setA(true);
    try {
      const campos = { nome: nome.trim(), equipa_id: equipa || null, equipas_extra: extra.filter((x) => x !== equipa), telefone: telefone.trim() || null, notas: notas.trim() || null, ativa };
      const r = nova ? await supabase.from('mnt_pessoas').insert(campos) : await supabase.from('mnt_pessoas').update(campos).eq('id', pessoa.id);
      if (r.error) throw r.error;
      if (!nova && nome.trim() !== pessoa.nome) await supabase.from('mnt_equipas').update({ chefe: nome.trim() }).eq('chefe_id', pessoa.id);
      await ref.recarregar();
      aoFechar(nova ? `${nome.trim()} acrescentado.` : 'Alterações guardadas.');
    } catch (e) { setErro(mensagemErro(e)); setA(false); }
  }

  async function apagar() {
    if (!window.confirm(`Apagar ${pessoa.nome}? Se já tiver horas registadas, fica só inativo, para manter o histórico.`)) return;
    setA(true);
    try {
      const { count, error } = await supabase.from('mnt_registo_pessoas').select('id', { count: 'exact', head: true }).eq('pessoa_id', pessoa.id);
      if (error) throw error;
      const r = count > 0
        ? await supabase.from('mnt_pessoas').update({ ativa: false }).eq('id', pessoa.id)
        : await supabase.from('mnt_pessoas').delete().eq('id', pessoa.id);
      if (r.error) throw r.error;
      await supabase.from('mnt_equipas').update({ chefe_id: null, chefe: null }).eq('chefe_id', pessoa.id);
      await ref.recarregar();
      aoFechar(count > 0 ? `${pessoa.nome} ficou inativo (tem horas registadas).` : `${pessoa.nome} apagado.`);
    } catch (e) { setErro(mensagemErro(e)); setA(false); }
  }

  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label={nova ? 'Novo trabalhador' : 'Editar ' + pessoa.nome}>
      <div className="janela peq">
        <div className="topo">
          <div><div className="sobre">{nova ? 'Novo trabalhador' : 'Trabalhador'}</div><h1>{nome || 'Nome'}</h1></div>
          <button className="btn" onClick={() => aoFechar(null)}>Fechar</button>
        </div>
        <div className="campo"><label className="etq" htmlFor="pn">Nome</label><input id="pn" value={nome} onChange={(e) => setNome(e.target.value)} autoFocus={nova} /></div>
        <div className="campo">
          <label className="etq" htmlFor="pe">Equipa</label>
          <select id="pe" value={equipa} onChange={(e) => setEquipa(e.target.value)}>
            <option value="">— sem equipa —</option>
            {equipas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
        </div>
        <div className="campo">
          <span className="etq">Também trabalha em</span>
          <div className="chips">
            {equipas.filter((e) => e.id !== equipa).map((e) => (
              <button key={e.id} type="button" className={'chip' + (extra.includes(e.id) ? ' on' : '')} onClick={() => setExtra(extra.includes(e.id) ? extra.filter((x) => x !== e.id) : [...extra, e.id])}>
                <span className="q" style={{ background: e.cor, width: 10, height: 10, borderRadius: 3, display: 'inline-block', marginRight: 6 }} />{e.nome}
              </button>
            ))}
          </div>
          <span className="mudo" style={{ fontSize: 13 }}>Aparece também na lista dessas equipas e conta para os alertas de férias delas.</span>
        </div>
        <div className="campo"><label className="etq" htmlFor="pt">Telefone</label><input id="pt" type="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} /></div>
        <div className="campo"><label className="etq" htmlFor="pno">Notas</label><textarea id="pno" value={notas} onChange={(e) => setNotas(e.target.value)} /></div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={ativa} onChange={(e) => setAtiva(e.target.checked)} /> Ativo (aparece nas listas e no link das equipas)</label>
        {erro && <div className="erro-caixa" role="alert">{erro}</div>}
        <div className="acoes" style={{ justifyContent: 'space-between' }}>
          {!nova ? <button className="btn perigo" onClick={apagar} disabled={a}>Apagar…</button> : <span />}
          <button className="btn prim" onClick={guardar} disabled={a}>{a ? 'A guardar…' : 'Guardar'}</button>
        </div>
      </div>
    </div>
  );
}
