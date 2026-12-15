import { isoDia } from './datas.js';
import { pessoasDaVisita } from './ausencias.js';

/**
 * Alertas das próximas semanas.
 * visitas: já expandidas (recorrencia.expandir) entre hoje e o fim da janela
 * Devolve { ausencias: [{ a, pessoa, visitas: [{ v, chave, tratado }] }], feriados: [...], porTratar }
 */
export function calcularAlertas({ visitas, ausencias, pessoas, equipas, feriadoNome, tratados, feriados = [], jardim = {} }) {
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
    else if (feriadoNome[dia] && afetaJardim(feriados, dia, jardim[v.jardim_id])) { motivo = 'no_feriado'; data = dia; }
    if (!motivo) continue;
    if (motivo === 'no_feriado') {
      const f = feriados.find((x) => x.data === dia && x.concelho);
      if (f && !jardim[v.jardim_id]?.concelho) motivo = 'confirmar_concelho';
    }
    const chave = `fer|${data}|${v.chave}`;
    const tratado = t.has(chave);
    if (!tratado) porTratar += 1;
    (porFeriado[data] ||= []).push({ v, chave, tratado, motivo });
  }
  for (const data of Object.keys(porFeriado).sort()) ferAl.push({ data, nome: feriadoNome[data], visitas: porFeriado[data] });

  return { ausencias: ausAl, feriados: ferAl, porTratar };
}

// um feriado municipal só conta para os jardins desse concelho (sem concelho preenchido, conta para confirmar)
export function afetaJardim(feriados, dia, j) {
  const doDia = feriados.filter((f) => f.data === dia);
  if (!doDia.length) return true;
  if (doDia.some((f) => !f.concelho)) return true;
  if (!j?.concelho) return true;
  const norm = (x) => (x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  return doDia.some((f) => norm(f.concelho) === norm(j.concelho));
}

/**
 * Outros alertas: sobreposições, visitas sem registo, horas planeadas vs horas ideais,
 * avenças sem visitas e visitas sem avença.
 * passadas: visitas expandidas dos últimos dias (até anteontem); futuras: as da janela
 */
export function outrosAlertas({ passadas, futuras, registos, avencas, jardins, tratados, pessoas, hoje }) {
  const t = tratados || new Set();
  const out = { sobre: [], semRegisto: [], horas: [], semVisitas: [], semAvenca: [], porTratar: 0 };
  const conta = (x) => { if (!x.tratado) out.porTratar += 1; return x; };

  // sobreposições na janela (cada par uma vez)
  const vistos = new Set();
  for (const v of futuras) {
    for (const o of v.sobre || []) {
      const par = [v.chave, o.chave].sort().join('~');
      if (vistos.has(par)) continue;
      vistos.add(par);
      const chave = 'sob|' + par;
      out.sobre.push(conta({ v, o, chave, tratado: t.has(chave) }));
    }
  }

  // visitas que já passaram há mais de dois dias sem registo
  const limite = isoDia(new Date(hoje.getTime() - 2 * 86400000));
  for (const v of passadas) {
    const dia = isoDia(v.inicio);
    if (dia >= limite) continue;
    const feita = registos.some((r) => (r.intervencao_id === v.intervencao_id && r.data_prevista === v.data_original) || (r.jardim_id === v.jardim_id && r.data === dia));
    if (feita) continue;
    const chave = 'reg|' + v.chave;
    out.semRegisto.push(conta({ v, chave, tratado: t.has(chave) }));
  }

  // avenças em vigor
  const hojeIso = isoDia(hoje);
  const atual = {};
  // em vigor hoje, ou a próxima a começar (ex.: avenças que arrancam a 1 de janeiro)
  for (const a of [...avencas].sort((x, y) => (x.desde < y.desde ? -1 : 1))) {
    if (a.ate && a.ate < hojeIso) continue;
    if (!atual[a.jardim_id] || atual[a.jardim_id].desde > hojeIso) atual[a.jardim_id] = atual[a.jardim_id] && a.desde > hojeIso ? atual[a.jardim_id] : a;
  }
  const ativos = jardins.filter((j) => j.ativo !== false);

  // horas planeadas nas próximas 4 semanas, convertidas para um mês
  const fim4 = new Date(hoje.getTime() + 28 * 86400000);
  const plan = {};
  const comVisitas = new Set();
  for (const v of futuras) {
    comVisitas.add(v.jardim_id);
    if (v.inicio >= fim4) continue;
    const n = Math.max(1, pessoasDaVisita(v, pessoas).length);
    plan[v.jardim_id] = (plan[v.jardim_id] || 0) + (v.duracao_min / 60) * n;
  }
  const fator = 365.25 / 12 / 28;
  for (const j of ativos) {
    const a = atual[j.id];
    if (!a?.horas_ideais) continue;
    const mes = (plan[j.id] || 0) * fator;
    const ideal = Number(a.horas_ideais);
    if (!comVisitas.has(j.id)) continue;
    const dif = mes - ideal;
    if (Math.abs(dif) < 2 || Math.abs(dif) / ideal < 0.25) continue;
    const chave = `hor|${j.id}|${hojeIso.slice(0, 7)}`;
    out.horas.push(conta({ j, mes, ideal, chave, tratado: t.has(chave) }));
  }
  out.horas.sort((x, y) => Math.abs(y.mes - y.ideal) / y.ideal - Math.abs(x.mes - x.ideal) / x.ideal);

  for (const j of ativos) {
    if (atual[j.id] && !comVisitas.has(j.id)) {
      const chave = 'ava|' + j.id;
      out.semVisitas.push(conta({ j, chave, tratado: t.has(chave) }));
    }
    if (!atual[j.id] && comVisitas.has(j.id) && j.tipo_custo !== 'contrato') {
      const chave = 'sav|' + j.id;
      out.semAvenca.push(conta({ j, chave, tratado: t.has(chave) }));
    }
  }
  return out;
}
