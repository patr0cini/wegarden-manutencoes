import React, { useEffect, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// tarefas sazonais do jardim: em cada ano, uma semana antes da data, viram uma indicação "até estar feita"
export default function PlanoAnual({ jardimId }) {
  const [lista, setLista] = useState(null);
  const [gerados, setGerados] = useState({});
  const [edit, setEdit] = useState(null);
  const [erro, setErro] = useState(null);
  const carregar = async () => {
    const { data, error } = await supabase.from('mnt_plano_anual').select('*').eq('jardim_id', jardimId).order('mes').order('dia');
    if (error) { setErro(mensagemErro(error)); return; }
    setLista(data);
    const ids = data.map((x) => x.id);
    if (ids.length) {
      const g = await supabase.from('mnt_plano_gerado').select('plano_id, ano').in('plano_id', ids);
      const m = {};
      for (const x of g.data || []) (m[x.plano_id] ||= []).push(x.ano);
      setGerados(m);
    }
  };
  useEffect(() => { carregar(); }, [jardimId]);

  async function guardar() {
    setErro(null);
    if (!edit.titulo.trim()) { setErro('Dá um título à tarefa (ex.: Poda das roseiras).'); return; }
    const campos = { jardim_id: jardimId, mes: +edit.mes, dia: Math.min(28, Math.max(1, +edit.dia || 1)), titulo: edit.titulo.trim(), texto: edit.texto.trim() || null, tarefas: edit.tarefas.split('\n').map((t) => t.trim()).filter(Boolean), ativo: edit.ativo };
    const { error } = edit.id ? await supabase.from('mnt_plano_anual').update(campos).eq('id', edit.id) : await supabase.from('mnt_plano_anual').insert(campos);
    if (error) { setErro(mensagemErro(error)); return; }
    setEdit(null);
    await supabase.rpc('mnt_gerar_plano_anual');
    carregar();
  }
  async function apagar() {
    if (!window.confirm(`Apagar “${edit.titulo}” do plano anual? As indicações já criadas ficam.`)) return;
    const { error } = await supabase.from('mnt_plano_anual').delete().eq('id', edit.id);
    if (error) { setErro(mensagemErro(error)); return; }
    setEdit(null);
    carregar();
  }

  const ano = new Date().getFullYear();
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h2>Plano anual</h2>
        <button className="btn peq" onClick={() => setEdit({ mes: new Date().getMonth() + 1, dia: 1, titulo: '', texto: '', tarefas: '', ativo: true })}>+ Tarefa sazonal</button>
      </div>
      <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Ex.: poda em fevereiro, adubação em março, revisão da rega em maio. Uma semana antes da data, a tarefa aparece sozinha às equipas como indicação, até ser feita.</p>
      {erro && !edit && <div className="erro-caixa">{erro}</div>}
      {lista && !lista.length && <p className="mudo" style={{ margin: 0 }}>Sem tarefas sazonais.</p>}
      {(lista || []).map((x) => (
        <button key={x.id} className="plano-linha" onClick={() => setEdit({ ...x, texto: x.texto || '', tarefas: (x.tarefas || []).join('\n') })} style={{ opacity: x.ativo ? 1 : 0.5 }}>
          <span className="plano-data">{x.dia} {MESES[x.mes - 1].slice(0, 3)}</span>
          <span style={{ flex: 1 }}><strong>{x.titulo}</strong>{x.tarefas?.length ? <small> · {x.tarefas.length} tarefas</small> : null}</span>
          <small className="mudo">{!x.ativo ? 'em pausa' : gerados[x.id]?.includes(ano) ? `enviada em ${ano}` : ''}</small>
        </button>
      ))}
      {edit && (
        <div className="veu" style={{ alignItems: 'center' }}>
          <div className="janela peq" role="dialog" aria-modal="true" aria-label="Tarefa do plano anual">
            <h2>{edit.id ? 'Tarefa sazonal' : 'Nova tarefa sazonal'}</h2>
            <div className="linha2">
              <div className="campo"><label className="etq" htmlFor="pa-m">Mês</label><select id="pa-m" value={edit.mes} onChange={(e) => setEdit({ ...edit, mes: e.target.value })}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></div>
              <div className="campo"><label className="etq" htmlFor="pa-d">Dia</label><input id="pa-d" type="number" min="1" max="28" value={edit.dia} onChange={(e) => setEdit({ ...edit, dia: e.target.value })} /></div>
            </div>
            <div className="campo"><label className="etq" htmlFor="pa-t">Título</label><input id="pa-t" value={edit.titulo} onChange={(e) => setEdit({ ...edit, titulo: e.target.value })} placeholder="ex.: Poda das roseiras" /></div>
            <div className="campo"><label className="etq" htmlFor="pa-x">Indicações para a equipa</label><textarea id="pa-x" value={edit.texto} onChange={(e) => setEdit({ ...edit, texto: e.target.value })} /></div>
            <div className="campo"><label className="etq" htmlFor="pa-c">Checklist (uma tarefa por linha)</label><textarea id="pa-c" value={edit.tarefas} onChange={(e) => setEdit({ ...edit, tarefas: e.target.value })} /></div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })} /> Ativa (desliga para pôr em pausa)</label>
            {erro && <div className="erro-caixa">{erro}</div>}
            <div className="acoes" style={{ justifyContent: 'space-between' }}>
              <div>{edit.id && <button className="btn perigo" onClick={apagar}>Apagar…</button>}</div>
              <div className="acoes"><button className="btn" onClick={() => { setEdit(null); setErro(null); }}>Cancelar</button><button className="btn prim" onClick={guardar}>Guardar</button></div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
