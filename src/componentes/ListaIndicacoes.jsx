import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { dataCurta, deLocal } from '../lib/datas.js';
import { urlFoto, progresso, TIPOS } from '../lib/indicacoes.js';
import { hojeLisboa, isoDia } from '../lib/datas.js';
import EditorIndicacao from './EditorIndicacao.jsx';

const FILTROS = [['aberta', 'Abertas'], ['concluida', 'Concluídas'], ['cancelada', 'Canceladas']];

// indicações de um jardim (ficha do jardim e janela da visita)
export function ListaIndicacoes({ jardimId, compacta, soAbertas, dia }) {
  const ref = useReferencias();
  const [estado, setEstado] = useState('aberta');
  const [equipa, setEquipa] = useState('');
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState(null);
  const [aberta, setAberta] = useState(null); // {indicacao} | {nova: true}
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let q = supabase.from('mnt_indicacoes').select('*, mnt_indicacao_tarefas(*), mnt_indicacao_marcas(*)').eq('estado', estado).order('criado_em', { ascending: false }).limit(200);
    if (jardimId) q = q.eq('jardim_id', jardimId);
    setLista(null);
    q.then(({ data, error }) => { if (error) setErro(error.message); else setLista(data); });
  }, [estado, jardimId, versao]);

  const visiveis = (lista || []).filter((i) => !equipa || ref.jardim[i.jardim_id]?.equipa_habitual_id === equipa);

  return (
    <>
      <div className="acoes" style={{ justifyContent: 'space-between' }}>
        <div className="acoes">
          {!soAbertas && <div className="segmentos" role="tablist" aria-label="Estado">
            {FILTROS.map(([k, t]) => <button key={k} role="tab" aria-selected={estado === k} className={estado === k ? 'on' : ''} onClick={() => setEstado(k)}>{t}</button>)}
          </div>}
          {!jardimId && (
            <select value={equipa} onChange={(e) => setEquipa(e.target.value)} aria-label="Equipa habitual do jardim" className="btn">
              <option value="">Todas as equipas</option>
              {ref.equipas.filter((e) => e.ativa).map((e) => <option key={e.id} value={e.id}>Equipa {e.nome}</option>)}
            </select>
          )}
        </div>
        <button className="btn prim" type="button" onClick={() => setAberta({ nova: true })}>+ Nova indicação</button>
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      {!lista && <p className="mudo">A carregar…</p>}
      {lista && !visiveis.length && <p className="mudo">{estado === 'aberta' ? 'Não há indicações por cumprir neste jardim.' : 'Nada para mostrar.'}</p>}
      <div className={compacta ? 'ind-lista compacta' : 'ind-lista'}>
        {visiveis.map((i) => {
          const j = ref.jardim[i.jardim_id];
          const eq = ref.equipa[j?.equipa_habitual_id];
          const t = [...(i.mnt_indicacao_tarefas || [])].sort((a, b) => a.ordem - b.ordem);
          return (
            <button key={i.id} className="cartao ind-cartao" onClick={() => setAberta({ indicacao: i })}>
              <div className="ind-cab">
                {!jardimId && <span className="ind-jardim">{eq && <span className="q" style={{ background: eq.cor }} />}{j?.nome || '?'}</span>}
                <span className="mudo">{dataCurta(deLocal(i.criado_em.slice(0, 10)))}{i.autor_nome ? ' · ' + i.autor_nome : ''}</span>
              </div>
              <span className={'pilula tipo-' + (i.tipo || 'ate_feita')}>{TIPOS[i.tipo || 'ate_feita'].nome}{i.tipo === 'pontual' ? ' · ' + dataCurta(deLocal(i.a_partir_de)) : ''}{i.tipo === 'recorrente' && i.ate ? ' · até ' + dataCurta(deLocal(i.ate)) : ''}</span>
              <h3>{i.titulo}</h3>
              {t.length > 0 && (
                <ul className="ind-tarefas">
                  {t.map((x) => i.tipo === 'recorrente'
                    ? <li key={x.id}><span className="caixa" />{x.texto}</li>
                    : <li key={x.id} className={x.feita_em ? 'on' : ''}><span className="caixa">{x.feita_em ? '✓' : ''}</span>{x.texto}{x.feita_em && <span className="mudo"> · {dataCurta(deLocal(x.feita_em.slice(0, 10)))}{ref.equipa[x.equipa_id] ? ', ' + ref.equipa[x.equipa_id].nome : ''}</span>}</li>)}
                </ul>
              )}
              {i.texto && <p className="ind-texto"><strong>Notas:</strong> {i.texto}</p>}
              {i.fotos?.length > 0 && (
                <div className="fotos mini">{i.fotos.slice(0, 4).map((c) => <img key={c} src={urlFoto(c)} alt="" />)}{i.fotos.length > 4 && <span className="mudo">+{i.fotos.length - 4}</span>}</div>
              )}
              <span className={'pilula' + (i.estado === 'aberta' && progresso(i, isoDia(hojeLisboa())) !== 'Não cumprida no dia' ? '' : ' aviso')}>{progresso(i, isoDia(hojeLisboa()))}</span>
            </button>
          );
        })}
      </div>
      {aberta && <EditorIndicacao indicacao={aberta.indicacao || null} jardimId={jardimId} dia={dia} aoFechar={(mudou) => { setAberta(null); if (mudou) setVersao((v) => v + 1); }} />}
    </>
  );
}
