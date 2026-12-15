import { isoDia, diaSemana } from './datas.js';
import { pessoasDaVisita, pertence, ausentesNoDia } from './ausencias.js';

export const HORAS_DIA = 8;

// marca em cada visita as outras da mesma equipa que se cruzam no tempo (v.sobre = [nomes])
export function marcarSobreposicoes(visitas) {
  const grupos = {};
  for (const v of visitas) {
    v.sobre = [];
    if (!v.equipa_id) continue;
    (grupos[v.equipa_id + '|' + isoDia(v.inicio)] ||= []).push(v);
  }
  for (const g of Object.values(grupos)) {
    g.sort((a, b) => a.inicio - b.inicio);
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length && g[j].inicio < g[i].fim; j++) {
        g[i].sobre.push(g[j]);
        g[j].sobre.push(g[i]);
      }
    }
  }
  return visitas;
}

// horas-pessoa planeadas e disponíveis por equipa e por dia
export function cargaPorDia({ visitas, dias, equipas, pessoas, ausencias, feriados }) {
  const out = {};
  for (const e of equipas) {
    out[e.id] = {};
    const membros = pessoas.filter((p) => p.ativa && pertence(p, e.id));
    for (const d of dias) {
      const iso = isoDia(d);
      const fora = ausentesNoDia(ausencias, iso);
      const util = diaSemana(d) < 5 && !feriados.has(iso);
      const presentes = membros.filter((p) => !fora.has(p.id));
      const disp = util ? presentes.length * HORAS_DIA : 0;
      const plan = visitas
        .filter((v) => v.equipa_id === e.id && isoDia(v.inicio) === iso)
        .reduce((s, v) => s + (v.duracao_min / 60) * Math.max(1, pessoasDaVisita(v, pessoas).filter((id) => !fora.has(id)).length || 1), 0);
      out[e.id][iso] = { plan, disp, membros: membros.length, ausentes: membros.length - presentes.length, util };
    }
  }
  return out;
}
