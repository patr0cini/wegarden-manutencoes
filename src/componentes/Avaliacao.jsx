import React, { useEffect, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, dataLonga, deLocal } from '../lib/datas.js';
import { urlFoto, enviarFoto } from '../lib/indicacoes.js';

// adaptado do “Formulário de Avaliação Manutenções” (Microsoft Forms)
export const NOTAS = [['limpeza', 'Limpeza do espaço'], ['relvado', 'Estado do relvado'], ['plantas', 'Estado das plantas e arbustos'], ['flores', 'Estado das flores'], ['arvores', 'Estado das árvores']];
export const REGA = [['rega_tubagens', 'Estado das tubagens'], ['rega_aspersores', 'Funcionamento dos aspersores/pulverizadores'], ['rega_cobertura', 'Cobertura de rega'], ['rega_programacao', 'Programação do sistema de rega']];
const ROTULO = { 1: 'Mau', 2: 'Fraco', 3: 'Razoável', 4: 'Bom', 5: 'Muito bom' };

export function mediaNotas(a) {
  const v = NOTAS.map(([k]) => a[k]).filter((x) => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

async function autorAtual() {
  const { data: u } = await supabase.auth.getUser();
  const { data: p } = await supabase.from('mnt_perfis').select('nome, email').eq('user_id', u.user.id).maybeSingle();
  return p?.nome || p?.email || u.user.email;
}

export function EditorAvaliacao({ jardimId, avaliacao, aoFechar }) {
  const ref = useReferencias();
  const nova = !avaliacao;
  const v0 = avaliacao || { data: isoDia(hojeLisboa()), sem_rega: false, fotos: [] };
  const [f, setF] = useState({ ...v0 });
  const [criarInd, setCriarInd] = useState(true);
  const [aEnviar, setAEnviar] = useState(0);
  const [a, setA] = useState(false);
  const [erro, setErro] = useState(null);
  const j = ref.jardim[jardimId];
  const muda = (k, v) => setF((x) => ({ ...x, [k]: v }));

  async function juntarFotos(lista) {
    for (const fi of lista.slice(0, 10 - (f.fotos || []).length)) {
      setAEnviar((n) => n + 1);
      try { const c = await enviarFoto(fi, jardimId); setF((x) => ({ ...x, fotos: [...(x.fotos || []), c] })); } catch (e) { setErro(mensagemErro(e)); } finally { setAEnviar((n) => n - 1); }
    }
  }

  async function guardar() {
    setErro(null);
    if (!f.data) { setErro('Indica a data.'); return; }
    if (aEnviar) { setErro('Espera que as fotografias acabem de enviar.'); return; }
    if (NOTAS.every(([k]) => f[k] == null) && !f.observacoes?.trim()) { setErro('Dá pelo menos uma nota ou escreve uma observação.'); return; }
    setA(true);
    try {
      const campos = {
        jardim_id: jardimId, data: f.data, sem_rega: !!f.sem_rega,
        ...Object.fromEntries(NOTAS.map(([k]) => [k, f[k] ?? null])),
        ...Object.fromEntries(REGA.map(([k]) => [k, f.sem_rega ? null : f[k] ?? null])),
        observacoes: f.observacoes?.trim() || null, acoes: f.acoes?.trim() || null,
        contactou_cliente: f.contactou_cliente ?? null, feedback_cliente: f.contactou_cliente ? f.feedback_cliente?.trim() || null : null, fotos: f.fotos || [],
      };
      let id = f.id;
      const autor = nova ? await autorAtual() : f.autor_nome;
      if (nova) {
        const { data, error } = await supabase.from('mnt_avaliacoes').insert({ ...campos, autor_nome: autor }).select('id').single();
        if (error) throw error;
        id = data.id;
      } else {
        const { error } = await supabase.from('mnt_avaliacoes').update(campos).eq('id', id);
        if (error) throw error;
      }
      // cada linha das ações corretivas passa a uma indicação para a equipa
      if (campos.acoes && criarInd && !f.indicacao_id) {
        const linhas = campos.acoes.split('\n').map((x) => x.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);
        const quando = f.data.split('-').reverse().join('/');
        let primeira = null;
        for (const linha of linhas) {
          // cada indicação leva a sua cópia das fotografias (apagar uma indicação apaga as suas)
          const fotos = [];
          for (const c of campos.fotos.slice(0, 6)) {
            const novo = `${jardimId}/${crypto.randomUUID()}.jpg`;
            const r = await supabase.storage.from('indicacoes').copy(c, novo);
            if (!r.error) fotos.push(novo);
          }
          const { data: ind, error } = await supabase.from('mnt_indicacoes').insert({
            jardim_id: jardimId, tipo: 'ate_feita', titulo: linha.length > 120 ? linha.slice(0, 117) + '…' : linha,
            texto: `Da avaliação de ${quando}.` + (linha.length > 120 ? '\n' + linha : ''), fotos, a_partir_de: isoDia(hojeLisboa()), autor_nome: autor,
          }).select('id').single();
          if (error) throw error;
          primeira ||= ind.id;
        }
        if (primeira) await supabase.from('mnt_avaliacoes').update({ indicacao_id: primeira }).eq('id', id);
      }
      aoFechar(true);
    } catch (e) { setErro(mensagemErro(e)); setA(false); }
  }

  async function apagar() {
    if (!window.confirm('Apagar esta avaliação? Não é possível recuperá-la.')) return;
    const { error } = await supabase.from('mnt_avaliacoes').delete().eq('id', f.id);
    if (error) setErro(mensagemErro(error)); else aoFechar(true);
  }

  const SimNao = ({ k, rotulo }) => (
    <div className="aval-sn">
      <span>{rotulo}</span>
      <div className="segmentos pequenos" role="radiogroup" aria-label={rotulo}>
        {[[true, 'Sim'], [false, 'Não']].map(([v, t]) => <button key={t} role="radio" aria-checked={f[k] === v} className={f[k] === v ? 'on' : ''} onClick={() => muda(k, f[k] === v ? null : v)}>{t}</button>)}
      </div>
    </div>
  );

  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Avaliação do jardim" onKeyDown={(e) => e.key === 'Escape' && aoFechar(false)}>
      <div className="janela" style={{ width: 'min(720px, 100%)' }}>
        <div className="topo">
          <div><div className="sobre">{nova ? 'Nova avaliação' : 'Avaliação' + (f.autor_nome ? ' · ' + f.autor_nome : '')}</div><h1>{j?.nome}</h1></div>
          <button className="btn" onClick={() => aoFechar(false)}>Fechar</button>
        </div>
        <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="campo" style={{ maxWidth: 220 }}><label className="etq" htmlFor="av-d">Data</label><input id="av-d" type="date" value={f.data} onChange={(e) => muda('data', e.target.value)} /></div>
          <div className="campo">
            <span className="etq">Avaliação do jardim (1 = mau, 5 = muito bom)</span>
            {NOTAS.map(([k, t]) => (
              <div key={k} className="aval-linha">
                <span>{t}</span>
                <div className="estrelas" role="radiogroup" aria-label={t}>
                  {[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={f[k] === n} title={ROTULO[n]} className={'n' + n + (f[k] === n ? ' on' : '')} onClick={() => muda(k, f[k] === n ? null : n)}>{n}</button>)}
                  <small>{f[k] ? ROTULO[f[k]] : 'não se aplica'}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="campo">
            <span className="etq">Sistemas de rega</span>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.sem_rega} onChange={(e) => muda('sem_rega', e.target.checked)} /> Este jardim não tem rega automática</label>
            {!f.sem_rega && REGA.map(([k, t]) => <SimNao key={k} k={k} rotulo={t + ' — está bem?'} />)}
          </div>
          <div className="campo"><label className="etq" htmlFor="av-o">Observações</label><textarea id="av-o" value={f.observacoes || ''} onChange={(e) => muda('observacoes', e.target.value)} /></div>
          <div className="campo">
            <label className="etq" htmlFor="av-a">Ações corretivas necessárias</label>
            <textarea id="av-a" value={f.acoes || ''} onChange={(e) => muda('acoes', e.target.value)} placeholder="Uma por linha: cada linha vira uma indicação para a equipa" />
            {f.indicacao_id ? <span className="mudo">Já passou às indicações da equipa.</span>
              : f.acoes?.trim() && <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={criarInd} onChange={(e) => setCriarInd(e.target.checked)} /> Criar uma indicação para a equipa por cada linha (aparecem na próxima visita, até estarem feitas)</label>}
          </div>
          <div className="campo">
            <span className="etq">Cliente</span>
            <SimNao k="contactou_cliente" rotulo="Contactou com o cliente?" />
            {f.contactou_cliente && <textarea aria-label="Feedback do cliente" value={f.feedback_cliente || ''} onChange={(e) => muda('feedback_cliente', e.target.value)} placeholder="Feedback do cliente" />}
          </div>
          <div className="campo">
            <span className="etq">Fotografias (até 10)</span>
            <div className="fotos">
              {(f.fotos || []).map((c) => (
                <span key={c} className="foto-mini"><a href={urlFoto(c)} target="_blank" rel="noreferrer"><img src={urlFoto(c)} alt="" /></a><button onClick={() => muda('fotos', f.fotos.filter((x) => x !== c))} aria-label="Tirar fotografia">×</button></span>
              ))}
              {(f.fotos || []).length < 10 && <label className="btn">📷 Juntar fotografias<input type="file" accept="image/*" multiple hidden onChange={(e) => { juntarFotos([...e.target.files]); e.target.value = ''; }} /></label>}
              {aEnviar > 0 && <span className="mudo">A enviar {aEnviar}…</span>}
            </div>
          </div>
        </section>
        {erro && <div className="erro-caixa" role="alert">{erro}</div>}
        <div className="acoes" style={{ justifyContent: 'space-between' }}>
          <div>{!nova && <button className="btn perigo" onClick={apagar} disabled={a}>Apagar…</button>}</div>
          <div className="acoes"><button className="btn" onClick={() => aoFechar(false)} disabled={a}>Cancelar</button><button className="btn prim" onClick={guardar} disabled={a}>{a ? 'A guardar…' : 'Guardar avaliação'}</button></div>
        </div>
      </div>
    </div>
  );
}

// lista das avaliações de um jardim (ficha do jardim)
export function ListaAvaliacoes({ jardimId }) {
  const [lista, setLista] = useState(null);
  const [aberta, setAberta] = useState(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    supabase.from('mnt_avaliacoes').select('*').eq('jardim_id', jardimId).order('data', { ascending: false }).limit(24).then(({ data }) => setLista(data || []));
  }, [jardimId, versao]);
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h2>Avaliações do diretor</h2>
        <button className="btn peq" onClick={() => setAberta({ nova: true })}>+ Avaliação</button>
      </div>
      {lista && !lista.length && <p className="mudo" style={{ margin: 0 }}>Ainda não há avaliações. Faz uma sempre que visitares o jardim.</p>}
      {(lista || []).map((x) => {
        const m = mediaNotas(x);
        const regaMal = REGA.filter(([k]) => x[k] === false).map(([, t]) => t.toLowerCase());
        return (
          <button key={x.id} className="aval-cartao" onClick={() => setAberta({ a: x })}>
            <span className={'aval-media n' + (m ? Math.round(m) : 0)}>{m ? m.toLocaleString('pt-PT', { maximumFractionDigits: 1 }) : '—'}</span>
            <span style={{ flex: 1, textAlign: 'left' }}>
              <strong>{dataLonga(deLocal(x.data))}</strong>{x.autor_nome ? <span className="mudo"> · {x.autor_nome}</span> : null}
              <small>{NOTAS.filter(([k]) => x[k]).map(([k, t]) => `${t.replace(/^Estado d(o|as|os) /, '')} ${x[k]}`).join(' · ')}</small>
              {regaMal.length > 0 && <small style={{ color: 'var(--erro)' }}>Rega com problemas: {regaMal.join(', ')}</small>}
              {x.acoes && <small>Ações: {x.acoes.split('\n')[0]}{x.indicacao_id ? ' · enviada à equipa' : ''}</small>}
            </span>
            {x.fotos?.length > 0 && <span className="mudo">📷 {x.fotos.length}</span>}
          </button>
        );
      })}
      {aberta && <EditorAvaliacao jardimId={jardimId} avaliacao={aberta.a || null} aoFechar={(m) => { setAberta(null); if (m) setVersao(versao + 1); }} />}
    </>
  );
}
