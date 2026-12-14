import { deLocal, isoDia, somaDias, diaSemana } from './datas.js';

export const TIPOS_AUSENCIA = { ferias: 'Férias', baixa: 'Baixa', falta: 'Falta', formacao: 'Formação', outro: 'Outro' };

// equipas a que a pessoa pertence (principal e outras)
export function equipasDe(p) {
  return [p?.equipa_id, ...(p?.equipas_extra || [])].filter(Boolean);
}

export function pertence(p, equipaId) {
  return equipasDe(p).includes(equipaId);
}

// ausência de cada pessoa neste dia (iso), se houver
export function ausentesNoDia(ausencias, dia) {
  const m = new Map();
  for (const a of ausencias || []) if (a.de <= dia && dia <= a.ate) m.set(a.pessoa_id, a);
  return m;
}

// dias úteis entre duas datas (iso), sem fins de semana nem feriados
export function diasUteis(de, ate, feriados) {
  let n = 0;
  for (let d = deLocal(de); isoDia(d) <= ate; d = somaDias(d, 1)) {
    if (diaSemana(d) < 5 && !feriados?.has(isoDia(d))) n += 1;
  }
  return n;
}

// pessoas que contam para uma visita: as planeadas, ou a equipa inteira se ninguém foi escolhido
export function pessoasDaVisita(v, pessoas) {
  if (v.pessoas?.length) return v.pessoas;
  return pessoas.filter((p) => p.ativa && pertence(p, v.equipa_id)).map((p) => p.id);
}
