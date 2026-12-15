import React, { useEffect, useState } from 'react';
import { urlFotoRegisto, momentoFoto } from '../lib/fotosRegisto.js';
import { TIPOS_CUSTO } from '../paginas/Lucro.jsx';
import { supabase, mensagemErro } from '../lib/supabase.js';
import { useReferencias } from '../lib/referencias.jsx';
import { hojeLisboa, isoDia, dataLonga, deLocal } from '../lib/datas.js';

const TRABALHOS = ['Corte de relva', 'Mondas', 'Podas', 'Rega', 'Limpeza', 'Sopro de folhas', 'Fertilização', 'Tratamento', 'Plantação', 'Sebes', 'Outro'];

/**
 * Editar ou criar um registo de visita no escritório.
 * registo: linha de mnt_registos com mnt_registo_pessoas, ou null para um registo novo
 */
export default function EditorRegisto({ registo, aoFechar }) {
  const ref = useReferencias();
  const novo = !registo;
  const r = registo || { data: isoDia(hojeLisboa()), trabalhos: [], mnt_registo_pessoas: [] };
  const [jardim, setJardim] = useState(r.jardim_id ? ref.jardim[r.jardim_id]?.nome || '' : '');
  const [equipa, setEquipa] = useState(r.equipa_id || '');
  const [data, setData] = useState(r.data);
  const [hIni, setHIni] = useState((r.hora_inicio || '').slice(0, 5));
  const [hFim, setHFim] = useState((r.hora_fim || '').slice(0, 5));
  const [viatura, setViatura] = useState(r.viatura_id || '');
  const [trab, setTrab] = useState(r.trabalhos || []);
  const [notas, setNotas] = useState(r.notas || '');
  const [pessoas, setPessoas] = useState(() => (r.mnt_registo_pessoas || []).map((p) => ({ pessoa_id: p.pessoa_id || '', nome_livre: p.nome_livre || '', horas: String(p.horas).replace('.', ',') })));
  const [confirmar, setConfirmar] = useState(false);
  const [a, setA] = useState(false);
  const [erro, setErro] = useState(null);

  const jardimEsc = ref.jardins.find((j) => j.nome.toLowerCase() === jardim.trim().toLowerCase());
  const num = (s) => Number(String(s).replace(',', '.'));
  const total = pessoas.reduce((s, p) => s + (num(p.horas) || 0), 0);

  function mudaPessoa(i, campo, valor) {
    const n = pessoas.slice();
    n[i] = { ...n[i], [campo]: valor };
    setPessoas(n);
  }

  async function guardar() {
    setErro(null);
    if (!jardimEsc) { setErro('Escolhe um jardim da lista.'); return; }
    if (!data) { setErro('Indica a data.'); return; }
    const linhas = pessoas.filter((p) => p.pessoa_id || p.nome_livre.trim());
    if (linhas.some((p) => !(num(p.horas) >= 0 && num(p.horas) <= 16))) { setErro('As horas de cada pessoa têm de estar entre 0 e 16.'); return; }
    setA(true);
    try {
      const campos = {
        jardim_id: jardimEsc.id, equipa_id: equipa || null, data, hora_inicio: hIni || null, hora_fim: hFim || null,
        viatura_id: viatura || null, trabalhos: trab, notas: notas.trim() || null,
      };
      let id = r.id;
      if (novo) {
        const { data: x, error } = await supabase.from('mnt_registos').insert({ ...campos, origem: 'escritorio' }).select('id').single();
        if (error) throw error;
        id = x.id;
      } else {
        const { error } = await supabase.from('mnt_registos').update(campos).eq('id', id);
        if (error) throw error;
        const d = await supabase.from('mnt_registo_pessoas').delete().eq('registo_id', id);
        if (d.error) throw d.error;
      }
      if (linhas.length) {
        const { error } = await supabase.from('mnt_registo_pessoas').insert(linhas.map((p) => ({
          registo_id: id, pessoa_id: p.pessoa_id || null, nome_livre: p.pessoa_id ? null : p.nome_livre.trim(), horas: num(p.horas),
        })));
        if (error) throw error;
      }
      aoFechar(true);
    } catch (e) { setErro(mensagemErro(e)); setA(false); }
  }

  async function apagar() {
    setA(true);
    const { error } = await supabase.from('mnt_registos').delete().eq('id', r.id);
    if (error) { setErro(mensagemErro(error)); setA(false); setConfirmar(false); return; }
    aoFechar(true);
  }

  return (
    <div className="veu" role="dialog" aria-modal="true" aria-label="Registo de visita" onKeyDown={(e) => e.key === 'Escape' && aoFechar(false)}>
      <div className="janela" style={{ width: 'min(760px, 100%)' }}>
        <div className="topo">
          <div>
            <div className="sobre">{novo ? 'Novo registo (escritório)' : `Registo ${r.origem === 'link' ? 'feito pelo link da equipa' : 'feito no escritório'}`}</div>
            <h1>{jardim || 'Registo de visita'}</h1>
          </div>
          <button className="btn" onClick={() => aoFechar(false)}>Fechar</button>
        </div>
        <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="linha2">
            <div className="campo">
              <label className="etq" htmlFor="rj">Jardim</label>
              <input id="rj" list="lista-jardins-reg" value={jardim} onChange={(e) => setJardim(e.target.value)} autoComplete="off" />
              <datalist id="lista-jardins-reg">{ref.jardins.map((j) => <option key={j.id} value={j.nome} />)}</datalist>
            </div>
            <div className="campo">
              <label className="etq" htmlFor="re">Equipa</label>
              <select id="re" value={equipa} onChange={(e) => setEquipa(e.target.value)}>
                <option value="">—</option>
                {ref.equipas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </select>
            </div>
          </div>
          <div className="linha3">
            <div className="campo"><label className="etq" htmlFor="rd">Data</label><input id="rd" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
            <div className="campo"><label className="etq" htmlFor="rhi">Chegada</label><input id="rhi" type="time" step="900" value={hIni} onChange={(e) => setHIni(e.target.value)} /></div>
            <div className="campo"><label className="etq" htmlFor="rhf">Saída</label><input id="rhf" type="time" step="900" value={hFim} onChange={(e) => setHFim(e.target.value)} /></div>
          </div>
          <div className="campo">
            <span className="etq">Pessoas e horas · total {total.toLocaleString('pt-PT')}h</span>
            {pessoas.map((p, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <select value={p.pessoa_id} onChange={(e) => mudaPessoa(i, 'pessoa_id', e.target.value)} aria-label="Pessoa" style={{ flex: 2, minHeight: 40, border: '1px solid var(--borda)', borderRadius: 10, padding: '0 8px' }}>
                  <option value="">{p.nome_livre ? `Outra: ${p.nome_livre}` : 'Escolher…'}</option>
                  {ref.pessoas.filter((x) => x.ativa || x.id === p.pessoa_id).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
                </select>
                <input value={p.horas} onChange={(e) => mudaPessoa(i, 'horas', e.target.value)} inputMode="decimal" aria-label="Horas" style={{ width: 80, minHeight: 40, border: '1px solid var(--borda)', borderRadius: 10, padding: '0 8px' }} />
                <span className="mudo">h</span>
                <button className="btn peq" onClick={() => setPessoas(pessoas.filter((_, j) => j !== i))} aria-label="Retirar pessoa">×</button>
              </div>
            ))}
            <div><button className="btn peq" onClick={() => setPessoas([...pessoas, { pessoa_id: '', nome_livre: '', horas: pessoas[0]?.horas || '' }])}>+ Pessoa</button></div>
          </div>
          <div className="campo">
            <span className="etq">O que se fez</span>
            <div className="chips">{TRABALHOS.map((t) => <button key={t} className={'chip' + (trab.includes(t) ? ' on' : '')} onClick={() => setTrab(trab.includes(t) ? trab.filter((x) => x !== t) : [...trab, t])}>{t}</button>)}</div>
          </div>
          <div className="campo">
            <label className="etq" htmlFor="rv">Viatura</label>
            <select id="rv" value={viatura} onChange={(e) => setViatura(e.target.value)}>
              <option value="">—</option>
              {ref.viaturas.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
            </select>
          </div>
          <div className="campo"><label className="etq" htmlFor="rn">Notas</label><textarea id="rn" value={notas} onChange={(e) => setNotas(e.target.value)} /></div>
          {r.fotos?.length > 0 && (
            <div className="campo">
              <span className="etq">Fotografias da equipa</span>
              <div className="fotos-linha">{r.fotos.map((c) => <a key={c} href={urlFotoRegisto(c)} target="_blank" rel="noreferrer" title={momentoFoto(c)}><img src={urlFotoRegisto(c)} alt={'Fotografia ' + momentoFoto(c)} style={{ width: 96, height: 96 }} /></a>)}</div>
            </div>
          )}
        </section>
        {!novo && ref.veValores && <CustosDoRegisto r={r} />}
        {erro && <div className="erro-caixa" role="alert">{erro}</div>}
        <div className="acoes" style={{ justifyContent: 'space-between' }}>
          <div>{!novo && <button className="btn perigo" onClick={() => setConfirmar(true)} disabled={a}>Apagar registo…</button>}</div>
          <div className="acoes">
            <button className="btn" onClick={() => aoFechar(false)} disabled={a}>Cancelar</button>
            <button className="btn prim" onClick={guardar} disabled={a}>{a ? 'A guardar…' : 'Guardar'}</button>
          </div>
        </div>
      </div>
      {confirmar && (
        <div className="veu" style={{ alignItems: 'center' }}>
          <div className="janela peq" role="alertdialog" aria-modal="true">
            <h2>Apagar este registo?</h2>
            <p className="mudo" style={{ margin: 0 }}>{jardim} · {data && dataLonga(deLocal(data))} · {total.toLocaleString('pt-PT')}h. O registo e as horas das pessoas deixam de existir e não é possível recuperá-los.</p>
            <div className="acoes" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setConfirmar(false)} disabled={a}>Não apagar</button>
              <button className="btn perigo" onClick={apagar} disabled={a}>{a ? 'A apagar…' : 'Apagar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// materiais e deslocações desta visita (entram no lucro do jardim)
function CustosDoRegisto({ r }) {
  const [lista, setLista] = useState([]);
  const [f, setF] = useState({ tipo: 'material', descricao: '', quantidade: '', valor: '' });
  const [erro, setErro] = useState(null);
  const num = (s) => { const n = Number(String(s).replace(/\s/g, '').replace(',', '.')); return s === '' || !Number.isFinite(n) ? null : n; };
  const carregar = () => supabase.from('mnt_custos').select('*').eq('registo_id', r.id).order('criado_em').then(({ data }) => setLista(data || []));
  useEffect(() => { carregar(); }, [r.id]);
  async function juntar() {
    setErro(null);
    const v = num(f.valor);
    if (!f.descricao.trim() || v == null) { setErro('Indica a descrição e o valor.'); return; }
    const { error } = await supabase.from('mnt_custos').insert({ jardim_id: r.jardim_id, registo_id: r.id, data: r.data, tipo: f.tipo, descricao: f.descricao.trim(), quantidade: num(f.quantidade), valor: v });
    if (error) { setErro(mensagemErro(error)); return; }
    setF({ ...f, descricao: '', quantidade: '', valor: '' });
    carregar();
  }
  async function apagar(x) {
    const { error } = await supabase.from('mnt_custos').delete().eq('id', x.id);
    if (error) setErro(mensagemErro(error)); else carregar();
  }
  const eur = (n) => (+n).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  return (
    <section className="cartao" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ fontSize: 17 }}>Materiais e deslocações desta visita</h2>
      {lista.map((x) => (
        <div key={x.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1 }}>{TIPOS_CUSTO[x.tipo]} · {x.descricao}{x.quantidade != null ? ` · ${(+x.quantidade).toLocaleString('pt-PT')}` : ''}</span>
          <strong>{eur(x.valor)}</strong>
          <button className="btn peq" onClick={() => apagar(x)} aria-label={'Apagar ' + x.descricao}>×</button>
        </div>
      ))}
      <div className="extra-form">
        <div className="campo" style={{ flex: '0 1 140px' }}><label className="etq" htmlFor="rc-t">Tipo</label><select id="rc-t" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>{Object.entries(TIPOS_CUSTO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>
        <div className="campo" style={{ flex: '2 1 200px' }}><label className="etq" htmlFor="rc-x">Descrição</label><input id="rc-x" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} placeholder="ex.: adubo, portagem" /></div>
        <div className="campo" style={{ flex: '0 1 80px' }}><label className="etq" htmlFor="rc-q">Quant.</label><input id="rc-q" inputMode="decimal" value={f.quantidade} onChange={(e) => setF({ ...f, quantidade: e.target.value })} /></div>
        <div className="campo" style={{ flex: '0 1 110px' }}><label className="etq" htmlFor="rc-v">Valor s/ IVA</label><input id="rc-v" inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} /></div>
        <button className="btn" onClick={juntar} style={{ alignSelf: 'flex-end' }}>Juntar</button>
      </div>
      {erro && <div className="erro-caixa">{erro}</div>}
      <span className="mudo" style={{ fontSize: 13 }}>Guarda-se logo, sem precisar de carregar em Guardar. Entra no lucro do jardim.</span>
    </section>
  );
}
