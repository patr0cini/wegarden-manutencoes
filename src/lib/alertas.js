import { isoDia } from './datas.js';
import { pessoasDaVisita } from './ausencias.js';

/**
 * Alertas das próximas semanas.
 * visitas: já expandidas (recorrencia.expandir) entre hoje e o fim da janela
 * Devolve { ausencias: [{ a, pessoa, visitas: [{ v, chave, tratado }] }], feriados: [...], porTratar }
 */
export function calcularAlertas({ visitas, ausencias, pessoas, equipas, feriadoNome, tratados }) {
  const pessoa = Object.fromEntries(pessoas.map((p) => [p.id, p]));
  const chefes = new Set(equipas.map((e) => e.chefe_id).filter(Boolean));
  const t = tratados || new Set();
  let porTratar = 0;

  const ausAl = [];
  for (const a of ausencias) {
    const p = pessoa[a.pessoa_id];
    if (!p) continue;
    const lista = [];
    for (const v of visitas) {
      const dia = isoDia(v.inicio);
      if (dia < a.de || dia > a.ate) continue;
      if (!pessoasDaVisita(v, pessoas).includes(p.id)) continue;
      const chave = `aus|${a.id}|${v.chave}`;
      const tratado = t.has(chave);
      if (!tratado) porTratar += 1;
      lista.push({ v, chave, tratado });
    }
    if (lista.length) ausAl.push({ a, pessoa: p, chefe: chefes.has(p.id), visitas: lista });
  }

  const ferAl = [];
  const porFeriado = {};
  for (const v of visitas) {
    const dia = isoDia(v.inicio);
    let motivo = null;
    let data = null;
    if (v.movidaFeriado) { motivo = 'movida'; data = v.movidaFeriado; }
    else if (feriadoNome[dia]) { motivo = 'no_feriado'; data = dia; }
    if (!motivo) continue;
    const chave = `fer|${data}|${v.chave}`;
    const tratado = t.has(chave);
    if (!tratado) porTratar += 1;
    (porFeriado[data] ||= []).push({ v, chave, tratado, motivo });
  }
  for (const data of Object.keys(porFeriado).sort()) ferAl.push({ data, nome: feriadoNome[data], visitas: porFeriado[data] });

  return { ausencias: ausAl, feriados: ferAl, porTratar };
}
