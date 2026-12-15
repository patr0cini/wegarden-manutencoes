import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase.js';

// tabelas pequenas usadas em todo o lado
const Ctx = createContext(null);

export function ReferenciasProvider({ children, papel = null }) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);

  const carregar = useCallback(async () => {
    const q = (t, ordem = 'nome') => supabase.from(t).select('*').order(ordem);
    const [eq, jd, ps, vt, cl, fr, au] = await Promise.all([
      q('mnt_equipas', 'ordem'), q('mnt_jardins'), q('mnt_pessoas'), q('mnt_viaturas'), q('mnt_clientes'), q('mnt_feriados', 'data'), q('mnt_ausencias', 'de'),
    ]);
    const e = [eq, jd, ps, vt, cl, fr].find((r) => r.error);
    if (e) { setErro(e.error.message); return; }
    setDados({ equipas: eq.data, jardins: jd.data, pessoas: ps.data, viaturas: vt.data, clientes: cl.data, feriados: fr.data, ausencias: au.error ? [] : au.data });
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const valor = useMemo(() => {
    if (!dados) return null;
    const porId = (lista) => Object.fromEntries(lista.map((x) => [x.id, x]));
    return {
      ...dados,
      equipa: porId(dados.equipas),
      jardim: porId(dados.jardins),
      pessoa: porId(dados.pessoas),
      viatura: porId(dados.viaturas),
      cliente: porId(dados.clientes),
      feriadoSet: new Set(dados.feriados.map((f) => f.data)),
      feriadoNacionalSet: new Set(dados.feriados.filter((f) => !f.concelho).map((f) => f.data)),
      feriadoNome: Object.fromEntries(dados.feriados.map((f) => [f.data, f.nome])),
      recarregar: carregar,
      papel,
      veValores: papel === 'direcao' || papel === 'escritorio',
    };
  }, [dados, carregar, papel]);

  if (erro) return <div className="centro"><div className="erro-caixa">Não foi possível carregar os dados: {erro}</div></div>;
  if (!valor) return <div className="centro mudo">A carregar…</div>;
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useRef_() {
  return useContext(Ctx);
}
export const useReferencias = useRef_;
