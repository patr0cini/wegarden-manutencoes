import React, { useEffect, useRef, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, dataCurta, deLocal } from '../lib/datas.js';
import { urlFoto, enviarFoto, BALDE, TIPOS } from '../lib/indicacoes.js';

const ESTADOS = { aberta: 'Aberta', concluida: 'Concluída', cancelada: 'Cancelada' };

/**
 * Criar ou editar uma indicação para as equipas.
 * indicacao: linha de mnt_indicacoes com mnt_indicacao_tarefas, ou null para uma nova
 * jardimId: jardim já escolhido (quando se cria a partir da ficha do jardim)
 */
export default function EditorIndicacao({ indicacao, jardimId, dia, aoFechar }) {
  const ref = useReferencias();
  const nova = !indicacao;
  const i = indicacao || { jardim_id: jardimId || '', tipo: dia ? 'pontual' : 'ate_feita', titulo: '', texto: '', fotos: [], a_partir_de: dia || isoDia(hojeLisboa()), ate: null, estado: 'aberta', mnt_indicacao_tarefas: [] };
  const [jardim, setJardim] = useState(i.jardim_id ? ref.jardim[i.jardim_id]?.nome || '' : '');
  const [titulo, setTitulo] = useState(i.titulo);
  const [texto, setTexto] = useState(i.texto || '');
  const [fotos, setFotos] = useState(i.fotos || []);
  const [aPartir, setAPartir] = useState(i.a_partir_de);
  const [tipo, setTipo] = useState(i.tipo || 'ate_feita');
  const [ate, setAte] = useState(i.ate || '');
  const marcas = i.mnt_indicacao_marcas || [];
  const ultimaMarca = (tid) => marcas.filter((m) => m.tarefa_id === tid).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
  const [tarefas, setTarefas] = useState(() => [...(i.mnt_indicacao_tarefas || [])].sort((a, b) => a.ordem - b.ordem).map((t) => ({ ...t })));
  const [aEnviar, setAEnviar] = useState(0);
  const [confirmar, setConfirmar] = useState(false);
  const [a, setA] = useState(false);
  const [erro, setErro] = useState(null);
  const removidas = useRef([]);
  const fotosNovas = useRef([]);
  const novaTarefa = useRef(null);

  const jardimEsc = ref.jardins.find((j) => j.nome.toLowerCase() === jardim.trim().toLowerCase());

  useEffect(() => {
    const f = (e) => e.key === 'Escape' && fechar(false);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  });

  async function fechar(mudou) {
    // fotografias enviadas nesta janela e não guardadas: apagar do bucket
    if (!mudou && fotosNovas.current.length) await supabase.storage.from(BALDE).remove(fotosNovas.current);
    aoFechar(mudou);
  }

  async function juntarFotos(lista) {
    if (!jardimEsc) { setErro('Escolhe primeiro o jardim.'); return; }
    setErro(null);
    setAEnviar((n) => n + lista.length);
    for (const f of lista) {
      try {
        const c = await enviarFoto(f, jardimEsc.id);
        fotosNovas.current.push(c);
        setFotos((x) => [...x, c]);
      } catch (e) { setErro('Não foi possível enviar uma fotografia: ' + mensagemErro(e)); }
      setAEnviar((n) => n - 1);
    }
  }

  function tirarFoto(c) { setFotos(fotos.filter((x) => x !== c)); }
  function mudaTarefa(k, v) { const n = tarefas.slice(); n[k] = { ...n[k], texto: v }; setTarefas(n); }
  function tiraTarefa(k) { if (tarefas[k].id) removidas.current.push(tarefas[k].id); setTarefas(tarefas.filter((_, j) => j !== k)); }
  function sobe(k) { if (!k) return; const n = tarefas.slice(); [n[k - 1], n[k]] = [n[k], n[k - 1]]; setTarefas(n); }
  function juntaTarefa() {
    const t = novaTarefa.current.value.trim();
    if (!t) return;
    setTarefas([...tarefas, { texto: t }]);
    novaTarefa.current.value = '';
    novaTarefa.current.focus();
  }

  async function guardar(estado) {
    setErro(null);
    if (!jardimEsc) { setErro('Escolhe um jardim da lista.'); return; }
    if (!titulo.trim()) { setErro('Escreve um título curto (ex.: “Podar a sebe da entrada”).'); return; }
    if (aEnviar) { setErro('Espera que as fotografias acabem de ser enviadas.'); return; }
    const pendente = novaTarefa.current?.value.trim();
    const lista = pendente ? [...tarefas, { texto: pendente }] : tarefas;
    setA(true);
    try {
      if (tipo === 'recorrente' && ate && ate < aPartir) throw new Error('A data de fim tem de ser depois do início.');
      const campos = { jardim_id: jardimEsc.id, tipo, titulo: titulo.trim(), texto: texto.trim() || null, fotos, a_partir_de: aPartir || isoDia(hojeLisboa()), ate: tipo === 'recorrente' && ate ? ate : null };
      if (estado) Object.assign(campos, { estado, concluida_em: estado === 'concluida' ? new Date().toISOString() : null });
      let id = i.id;
      if (nova) {
        const { data: u } = await supabase.auth.getUser();
        const { data: perfil } = await supabase.from('mnt_perfis').select('nome, email').eq('user_id', u.user.id).maybeSingle();
        const { data: x, error } = await supabase.from('mnt_indicacoes').insert({ ...campos, autor_nome: perfil?.nome || perfil?.email || u.user.email }).select('id').single();
        if (error) throw error;
        id = x.id;
      } else {
        const { error } = await supabase.from('mnt_indicacoes').update(campos).eq('id', id);
        if (error) throw error;
      }
      if (removidas.current.length) {
        const { error } = await supabase.from('mnt_indicacao_tarefas').delete().in('id', removidas.current);
        if (error) throw error;
      }
      for (const [k, t] of lista.entries()) {
        if (!t.texto.trim()) continue;
        const r = t.id
          ? await supabase.from('mnt_indicacao_tarefas').update({ texto: t.texto.trim(), ordem: k }).eq('id', t.id)
          : await supabase.from('mnt_indicacao_tarefas').insert({ indicacao_id: id, texto: t.texto.trim(), ordem: k });
        if (r.error) throw r.error;
      }
      // fotografias retiradas: apagar do bucket
      const tiradas = (i.fotos || []).filter((c) => !fotos.includes(c));
      if (tiradas.length) await supabase.storage.from(BALDE).remove(tiradas);
      fotosNovas.current = [];
      aoFechar(true);
    } catch (e) { setErro(mensagemErro(e)); setA(false); }
  }

  async function apagar() {
    setA(true);
    const { error } = await supabase.from('mnt_indicacoes').delete().eq('id', i.id);
    if (error) { setErro(mensagemErro(error)); setA(false); setConfirmar(false); return; }
    const todas = [...new Set([...(i.fotos || []), ...fotos])];
    if (todas.length) await supabase.storage.from(BALDE).remove(todas);
    aoFechar(true);
  }

  const nomeEquipa = (id) => ref.equipa[id]?.nome;

  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Indicação para as equipas">
      <div className="janela" style={{ width: 'min(820px, 100%)' }}>
        <div className="topo">
          <div>
            <div className="sobre">{nova ? 'Nova indicação para as equipas' : `Indicação · ${ESTADOS[i.estado]}${i.autor_nome ? ' · por ' + i.autor_nome : ''}`}</div>
            <h1>{titulo || 'Indicação'}</h1>
          </div>
          <button className="btn" onClick={() => fechar(false)}>Fechar</button>
        </div>
        <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="linha2">
            <div className="campo">
              <label className="etq" htmlFor="ij">Jardim</label>
              <input id="ij" list="lista-jardins-ind" value={jardim} onChange={(e) => setJardim(e.target.value)} autoComplete="off" />
              <datalist id="lista-jardins-ind">{ref.jardins.filter((j) => j.ativo).map((j) => <option key={j.id} value={j.nome} />)}</datalist>
            </div>
            <div className="campo">
              <label className="etq" htmlFor="ia">{tipo === 'pontual' ? 'Dia da visita' : 'A partir de'}</label>
              <input id="ia" type="date" value={aPartir} onChange={(e) => setAPartir(e.target.value)} />
            </div>
          </div>
          <div className="campo">
            <span className="etq">Quando aparece à equipa</span>
            <div className="chips" role="radiogroup" aria-label="Quando aparece à equipa">
              {Object.entries(TIPOS).map(([k, t]) => (
                <button key={k} type="button" role="radio" aria-checked={tipo === k} className={'opcao' + (tipo === k ? ' on' : '')} onClick={() => setTipo(k)}>{t.nome}</button>
              ))}
            </div>
            <span className="mudo">{TIPOS[tipo].ajuda}</span>
            {tipo === 'recorrente' && (
              <div className="campo" style={{ maxWidth: 320 }}>
                <label className="etq" htmlFor="iat">Até (opcional)</label>
                <input id="iat" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
              </div>
            )}
          </div>
          <div className="campo">
            <label className="etq" htmlFor="it">Título</label>
            <input id="it" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} placeholder="Ex.: Podar a sebe da entrada e limpar o canteiro norte" />
          </div>
          <div className="campo">
            <label className="etq" htmlFor="ix">Indicações</label>
            <textarea id="ix" value={texto} onChange={(e) => setTexto(e.target.value)} style={{ minHeight: 120 }} placeholder="O que há a fazer, onde, com que cuidados…" />
          </div>
          <div className="campo">
            <span className="etq">Fotografias</span>
            <div className="fotos">
              {fotos.map((c) => (
                <figure key={c} className="foto">
                  <a href={urlFoto(c)} target="_blank" rel="noreferrer"><img src={urlFoto(c)} alt="Fotografia da indicação" /></a>
                  <button className="btn peq" onClick={() => tirarFoto(c)} aria-label="Retirar fotografia">×</button>
                </figure>
              ))}
              {Array.from({ length: aEnviar }, (_, k) => <div key={'e' + k} className="foto a-enviar">A enviar…</div>)}
              <label className="foto juntar">
                <input type="file" accept="image/*" multiple onChange={(e) => { juntarFotos([...e.target.files]); e.target.value = ''; }} />
                + Fotografia
              </label>
            </div>
          </div>
          <div className="campo">
            <span className="etq">Checklist · a equipa marca cada tarefa quando regista a visita</span>
            {tarefas.map((t, k) => (
              <div key={t.id || 'n' + k} className="tarefa-ed">
                <span className={'caixa' + (t.feita_em && tipo !== 'recorrente' ? ' on' : '')} aria-hidden="true">{t.feita_em && tipo !== 'recorrente' ? '✓' : ''}</span>
                {t.feita_em && tipo !== 'recorrente'
                  ? <span style={{ flex: 1 }}>{t.texto} <span className="mudo">· feita a {dataCurta(deLocal(t.feita_em.slice(0, 10)))}{nomeEquipa(t.equipa_id) ? ' pela Equipa ' + nomeEquipa(t.equipa_id) : ''}</span></span>
                  : <input value={t.texto} onChange={(e) => mudaTarefa(k, e.target.value)} aria-label={'Tarefa ' + (k + 1)} />}
                {tipo === 'recorrente' && t.id && <span className="mudo" style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{ultimaMarca(t.id) ? 'feita a ' + dataCurta(deLocal(ultimaMarca(t.id).data)) : 'nunca marcada'}</span>}
                {(!t.feita_em || tipo === 'recorrente') && <button className="btn peq" onClick={() => sobe(k)} disabled={!k} aria-label="Subir tarefa">↑</button>}
                <button className="btn peq" onClick={() => tiraTarefa(k)} aria-label="Retirar tarefa">×</button>
              </div>
            ))}
            <div className="tarefa-ed">
              <span className="caixa" aria-hidden="true" />
              <input ref={novaTarefa} placeholder="Nova tarefa (Enter para juntar)" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); juntaTarefa(); } }} aria-label="Nova tarefa" />
              <button className="btn peq" onClick={juntaTarefa}>+ Juntar</button>
            </div>
            <span className="mudo">{tipo === 'recorrente'
              ? 'Em cada visita a equipa marca o que fez; fica o histórico por tarefa. Sem checklist, marca só “Feito”.'
              : 'Sem checklist, a equipa só indica que a indicação foi cumprida. Com checklist, a indicação fecha sozinha quando todas as tarefas estiverem feitas.'}</span>
          </div>
        </section>
        {erro && <div className="erro-caixa" role="alert">{erro}</div>}
        <div className="acoes" style={{ justifyContent: 'space-between' }}>
          <div className="acoes">
            {!nova && <button className="btn perigo" onClick={() => setConfirmar(true)} disabled={a}>Apagar…</button>}
            {!nova && i.estado === 'aberta' && <button className="btn" onClick={() => guardar('cancelada')} disabled={a}>Cancelar indicação</button>}
            {!nova && i.estado !== 'aberta' && <button className="btn" onClick={() => guardar('aberta')} disabled={a}>Reabrir</button>}
          </div>
          <div className="acoes">
            {!nova && i.estado === 'aberta' && <button className="btn" onClick={() => guardar('concluida')} disabled={a}>{tipo === 'recorrente' ? 'Terminar' : 'Dar como concluída'}</button>}
            <button className="btn prim" onClick={() => guardar()} disabled={a}>{a ? 'A guardar…' : nova ? 'Enviar às equipas' : 'Guardar'}</button>
          </div>
        </div>
        {confirmar && (
          <div className="erro-caixa" role="alertdialog" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: 1 }}>Apagar esta indicação, a checklist e as fotografias? Não dá para desfazer.</span>
            <button className="btn" onClick={() => setConfirmar(false)}>Não</button>
            <button className="btn perigo" onClick={apagar} disabled={a}>Apagar</button>
          </div>
        )}
      </div>
    </div>
  );
}
