import React, { useEffect, useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';

const TABELAS = {
  mnt_intervencoes: 'Visitas planeadas', mnt_excecoes: 'Visita mudada num dia', mnt_avencas: 'Avença', mnt_registos: 'Registo de visita',
  mnt_jardins: 'Ficha do jardim', mnt_custo_hora: 'Custo por hora', mnt_custos: 'Materiais e deslocações',
};
const ACOES = { insert: 'criou', update: 'alterou', delete: 'apagou' };
const CAMPOS = {
  nome: 'nome', morada: 'morada', concelho: 'concelho', equipa_id: 'equipa', equipa_habitual_id: 'equipa habitual', cliente_id: 'cliente', inicio: 'início', duracao_min: 'duração',
  rrule: 'repetição', pessoas: 'pessoas', viatura_id: 'viatura', notas: 'notas', ativa: 'ativa', ativo: 'ativo', cancelada: 'cancelada', novo_inicio: 'novo início',
  nova_duracao_min: 'nova duração', valor_mensal: 'valor/mês', horas_ideais: 'horas ideais', desde: 'desde', ate: 'até', data: 'data', hora_inicio: 'chegada', hora_fim: 'saída',
  trabalhos: 'trabalhos', valor: 'valor', descricao: 'descrição', tipo_custo: 'tipo de custo', plano_url: 'plano', lat: 'localização', lng: 'localização', fotos: 'fotografias',
};
const IGNORAR = new Set(['atualizado_em', 'criado_em', 'id', 'lng']);

function valor(k, v, ref) {
  if (v == null || v === '') return '—';
  if (k.endsWith('equipa_id') || k === 'equipa_habitual_id') return ref.equipa[v]?.nome || '?';
  if (k === 'cliente_id') return ref.cliente[v]?.nome || '?';
  if (k === 'viatura_id') return ref.viatura[v]?.nome || '?';
  if (k === 'pessoas') return (v || []).map((p) => ref.pessoa[p]?.nome || '?').join(', ') || '—';
  if (k === 'duracao_min' || k === 'nova_duracao_min') return `${Math.floor(v / 60)}h${v % 60 ? String(v % 60).padStart(2, '0') : ''}`;
  if (k === 'inicio' || k === 'novo_inicio') return String(v).replace('T', ' ').slice(0, 16);
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (k === 'lat') return 'atualizada';
  const s = String(v);
  return s.length > 80 ? s.slice(0, 80) + '…' : s;
}

export function descreverMudanca(h, ref) {
  if (h.acao !== 'update') return null;
  const out = [];
  for (const k of Object.keys(h.depois || {})) {
    if (IGNORAR.has(k)) continue;
    if (JSON.stringify(h.antes?.[k]) === JSON.stringify(h.depois[k])) continue;
    out.push(`${CAMPOS[k] || k}: ${valor(k, h.antes?.[k], ref)} → ${valor(k, h.depois[k], ref)}`);
  }
  return out;
}

export default function ListaHistorico({ jardimId, limite = 50, mostrarJardim = false }) {
  const ref = useReferencias();
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState(null);
  const [mais, setMais] = useState(limite);
  const [tabela, setTabela] = useState('');

  useEffect(() => {
    let q = supabase.from('mnt_historico').select('*').order('em', { ascending: false }).limit(mais);
    if (jardimId) q = q.eq('jardim_id', jardimId);
    if (tabela) q = q.eq('tabela', tabela);
    q.then(({ data, error }) => { if (error) setErro(mensagemErro(error)); else setLista(data); });
  }, [jardimId, mais, tabela]);

  if (erro) return <div className="erro-caixa">{erro}</div>;
  if (!lista) return <p className="mudo">A carregar…</p>;
  return (
    <div className="historico">
      {!jardimId && (
        <div className="filtros">
          <select value={tabela} onChange={(e) => setTabela(e.target.value)} aria-label="O que mudou" className="btn">
            <option value="">Todas as alterações</option>
            {Object.entries(TABELAS).filter(([k]) => ref.veValores || !['mnt_avencas', 'mnt_custo_hora', 'mnt_custos'].includes(k)).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </div>
      )}
      {!lista.length && <p className="mudo" style={{ margin: 0 }}>Ainda não há alterações registadas.</p>}
      {lista.map((h) => {
        if (!ref.veValores && ['mnt_avencas', 'mnt_custo_hora', 'mnt_custos'].includes(h.tabela)) return null;
        const det = descreverMudanca(h, ref);
        const linha = h.depois || h.antes || {};
        const quando = new Date(h.em).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
        if (h.acao === 'update' && !det.length) return null;
        return (
          <div key={h.id} className="hist-linha">
            <span className="hist-quando">{quando}</span>
            <div>
              <strong>{(h.por || 'sistema').replace(/@wegarden\.pt$/, '')}</strong> {ACOES[h.acao]} · {TABELAS[h.tabela] || h.tabela}
              {mostrarJardim && h.jardim_id && <> · <a href={'#/jardins/' + h.jardim_id}>{ref.jardim[h.jardim_id]?.nome || '?'}</a></>}
              {h.tabela === 'mnt_registos' && h.acao !== 'update' && linha.data && <span className="mudo"> de {linha.data}</span>}
              {h.tabela === 'mnt_custos' && h.acao !== 'update' && <span className="mudo"> · {linha.descricao} ({valor('valor', linha.valor, ref)} €)</span>}
              {h.tabela === 'mnt_avencas' && h.acao !== 'update' && <span className="mudo"> · {valor('valor_mensal', linha.valor_mensal, ref)} € desde {linha.desde}</span>}
              {det?.length > 0 && <ul>{det.map((d) => <li key={d}>{d}</li>)}</ul>}
            </div>
          </div>
        );
      })}
      {lista.length >= mais && <button className="btn peq" onClick={() => setMais(mais + limite)}>Ver mais</button>}
    </div>
  );
}
