import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { dataCurta, deLocal } from '../lib/datas.js';
import { urlFoto, progresso } from '../lib/indicacoes.js';
import EditorIndicacao from '../componentes/EditorIndicacao.jsx';

const FILTROS = [['aberta', 'Abertas'], ['concluida', 'Concluídas'], ['cancelada', 'Canceladas']];

// lista de indicações; jardimId limita a um jardim (ficha do jardim)
export function ListaIndicacoes({ jardimId, compacta }) {
  const ref = useReferencias();
  const [estado, setEstado] = useState('aberta');
  const [equipa, setEquipa] = useState('');
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState(null);
  const [aberta, setAberta] = useState(null); // {indicacao} | {nova: true}
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let q = supabase.from('mnt_indicacoes').select('*, mnt_indicacao_tarefas(*)').eq('estado', estado).order('criado_em', { ascending: false }).limit(200);
    if (jardimId) q = q.eq('jardim_id', jardimId);
    setLista(null);
    q.then(({ data, error }) => { if (error) setErro(error.message); else setLista(data); });
  }, [estado, jardimId, versao]);

  const visiveis = (lista || []).filter((i) => !equipa || ref.jardim[i.jardim_id]?.equipa_habitual_id === equipa);

  return (
    <>
      <div className="acoes" style={{ justifyContent: 'space-between' }}>
        <div className="acoes">
          <div className="segmentos" role="tablist" aria-label="Estado">
            {FILTROS.map(([k, t]) => <button key={k} role="tab" aria-selected={estado === k} className={estado === k ? 'on' : ''} onClick={() => setEstado(k)}>{t}</button>)}
          </div>
          {!jardimId && (
            <select value={equipa} onChange={(e) => setEquipa(e.target.value)} aria-label="Equipa habitual do jardim" className="btn">
              <option value="">Todas as equipas</option>
              {ref.equipas.filter((e) => e.ativa).map((e) => <option key={e.id} value={e.id}>Equipa {e.nome}</option>)}
            </select>
          )}
        </div>
        <button className="btn prim" onClick={() => setAberta({ nova: true })}>+ Nova indicação</button>
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      {!lista && <p className="mudo">A carregar…</p>}
      {lista && !visiveis.length && <p className="mudo">{estado === 'aberta' ? 'Não há indicações abertas.' : 'Nada para mostrar.'}</p>}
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
              <h3>{i.titulo}</h3>
              {i.texto && <p className="ind-texto">{i.texto}</p>}
              {i.fotos?.length > 0 && (
                <div className="fotos mini">{i.fotos.slice(0, 4).map((c) => <img key={c} src={urlFoto(c)} alt="" />)}{i.fotos.length > 4 && <span className="mudo">+{i.fotos.length - 4}</span>}</div>
              )}
              {t.length > 0 && (
                <ul className="ind-tarefas">
                  {t.map((x) => <li key={x.id} className={x.feita_em ? 'on' : ''}><span className="caixa">{x.feita_em ? '✓' : ''}</span>{x.texto}{x.feita_em && <span className="mudo"> · {dataCurta(deLocal(x.feita_em.slice(0, 10)))}{ref.equipa[x.equipa_id] ? ', ' + ref.equipa[x.equipa_id].nome : ''}</span>}</li>)}
                </ul>
              )}
              <span className={'pilula' + (i.estado === 'aberta' ? '' : ' aviso')}>{progresso(i)}</span>
            </button>
          );
        })}
      </div>
      {aberta && <EditorIndicacao indicacao={aberta.indicacao || null} jardimId={jardimId} aoFechar={(mudou) => { setAberta(null); if (mudou) setVersao((v) => v + 1); }} />}
    </>
  );
}

export default function Indicacoes() {
  return (
    <>
      <div className="topo">
        <div>
          <div className="sobre">Para as equipas</div>
          <h1>Indicações</h1>
        </div>
      </div>
      <p className="mudo" style={{ margin: 0, maxWidth: 760 }}>
        O que fica escrito aqui aparece no link da equipa, nas visitas a esse jardim, até estar cumprido. A equipa marca a checklist quando regista a visita.
      </p>
      <ListaIndicacoes />
    </>
  );
}
