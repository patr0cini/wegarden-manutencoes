import { RRule } from 'rrule';
import { deLocal, isoDia, diaSemana, somaDias, somaMin, hora, DIAS_LONGOS, dataCurta, MESES_CURTOS } from './datas.js';

const RR_DIAS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const DIAS_PLURAL = ['às segundas', 'às terças', 'às quartas', 'às quintas', 'às sextas', 'aos sábados', 'aos domingos'];
const ORDINAL = { 1: '1.ª', 2: '2.ª', 3: '3.ª', 4: '4.ª', '-1': 'última' };

// ---------- regra <-> objeto do formulário ----------

export function regraVazia(inicio) {
  const dias = [false, false, false, false, false, false, false];
  dias[diaSemana(inicio)] = true;
  return { freq: 'none', n: 1, dias, mensal: 'dia', fim: 'nunca', ate: null, vezes: 10 };
}

export function lerRegra(rrule, inicio) {
  const r = regraVazia(inicio);
  if (!rrule) return r;
  const partes = Object.fromEntries(rrule.replace(/^RRULE:/, '').split(';').filter(Boolean).map((p) => p.split('=')));
  r.freq = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }[partes.FREQ] || 'none';
  r.n = partes.INTERVAL ? parseInt(partes.INTERVAL, 10) : 1;
  if (r.freq === 'weekly' && partes.BYDAY) {
    r.dias = RR_DIAS.map((d) => partes.BYDAY.split(',').includes(d));
  }
  if (r.freq === 'monthly') r.mensal = partes.BYDAY ? 'posicao' : 'dia';
  if (partes.UNTIL) {
    const u = partes.UNTIL;
    r.fim = 'ate';
    r.ate = deLocal(`${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`);
  } else if (partes.COUNT) {
    r.fim = 'vezes';
    r.vezes = parseInt(partes.COUNT, 10);
  }
  return r;
}

// posição da data no mês: 1..4, ou -1 se for a última
export function posicaoNoMes(d) {
  const ord = Math.ceil(d.getUTCDate() / 7);
  return ord === 5 ? -1 : ord;
}

export function escreverRegra(r, inicio) {
  if (!r || r.freq === 'none') return null;
  let s = 'FREQ=' + { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' }[r.freq];
  if (r.n > 1) s += ';INTERVAL=' + r.n;
  if (r.freq === 'weekly') {
    const dias = RR_DIAS.filter((_, i) => r.dias[i]);
    s += ';BYDAY=' + (dias.length ? dias.join(',') : RR_DIAS[diaSemana(inicio)]);
  }
  if (r.freq === 'monthly') {
    s += r.mensal === 'posicao'
      ? ';BYDAY=' + posicaoNoMes(inicio) + RR_DIAS[diaSemana(inicio)]
      : ';BYMONTHDAY=' + inicio.getUTCDate();
  }
  if (r.fim === 'ate' && r.ate) s += ';UNTIL=' + isoDia(r.ate).replace(/-/g, '') + 'T235959Z';
  if (r.fim === 'vezes' && r.vezes > 0) s += ';COUNT=' + r.vezes;
  return s;
}

export function resumoRegra(r, inicio) {
  if (!r || r.freq === 'none') return `Só esta visita, a ${dataCurta(inicio)} ${inicio.getUTCFullYear()}`;
  const cada = (um, varios) => (r.n === 1 ? um : `De ${r.n} em ${r.n} ${varios}`);
  let t = '';
  if (r.freq === 'daily') t = cada('Todos os dias', 'dias');
  if (r.freq === 'weekly') {
    const ds = DIAS_PLURAL.filter((_, i) => r.dias[i]);
    const uteis = r.dias.slice(0, 5).every(Boolean) && !r.dias[5] && !r.dias[6];
    const lista = uteis ? 'de segunda a sexta' : ds.length > 1 ? ds.slice(0, -1).join(', ') + ' e ' + ds[ds.length - 1] : ds[0] || DIAS_PLURAL[diaSemana(inicio)];
    t = cada('Todas as semanas', 'semanas') + ', ' + lista;
  }
  if (r.freq === 'monthly') {
    t = cada('Todos os meses', 'meses') + (r.mensal === 'posicao'
      ? `, na ${ORDINAL[posicaoNoMes(inicio)]} ${DIAS_LONGOS[diaSemana(inicio)]}${diaSemana(inicio) < 5 ? '-feira' : ''}`
      : `, no dia ${inicio.getUTCDate()}`);
  }
  if (r.freq === 'yearly') t = cada('Todos os anos', 'anos') + `, a ${inicio.getUTCDate()} de ${MESES_CURTOS[inicio.getUTCMonth()]}`;
  if (r.fim === 'ate' && r.ate) t += `, até ${dataCurta(r.ate)} ${r.ate.getUTCFullYear()}`;
  else if (r.fim === 'vezes') t += `, ${r.vezes} visitas`;
  else t += ', sem fim';
  return t;
}

// termina a série no dia anterior a `dia` (para "esta e as seguintes")
export function cortarRegra(rrule, dia) {
  const ontem = somaDias(dia, -1);
  const base = rrule.split(';').filter((p) => p && !/^(UNTIL|COUNT)=/.test(p));
  base.push('UNTIL=' + isoDia(ontem).replace(/-/g, '') + 'T235959Z');
  return base.join(';');
}

// ---------- expansão ----------

function regraRRule(rrule, inicio) {
  const opts = RRule.parseString(rrule.replace(/^RRULE:/, ''));
  opts.dtstart = inicio;
  if (opts.wkst == null) opts.wkst = RRule.MO;
  return new RRule(opts);
}

function diaUtilSeguinte(d, feriados) {
  let x = somaDias(d, 1);
  while (diaSemana(x) > 4 || feriados.has(isoDia(x))) x = somaDias(x, 1);
  return x;
}

/**
 * Visitas previstas entre `de` (incl.) e `ate` (excl.), datas de parede.
 * intervencoes: linhas de mnt_intervencoes
 * excecoes: linhas de mnt_excecoes
 * feriados: Set de 'AAAA-MM-DD'
 */
export function expandir(intervencoes, excecoes, feriados, de, ate) {
  const exc = new Map(excecoes.map((e) => [e.intervencao_id + '|' + e.data_original, e]));
  const largo0 = somaDias(de, -21);
  const largo1 = somaDias(ate, 21);
  const out = [];
  for (const it of intervencoes) {
    if (it.ativa === false) continue;
    const inicio = deLocal(it.inicio);
    let datas = [];
    if (!it.rrule) {
      if (inicio >= largo0 && inicio < largo1) datas = [inicio];
    } else {
      try {
        datas = regraRRule(it.rrule, inicio).between(largo0, largo1, true);
      } catch (e) {
        console.warn('Regra inválida', it.id, it.rrule, e);
      }
    }
    for (const d of datas) {
      const original = isoDia(d);
      const e = exc.get(it.id + '|' + original);
      if (e && e.cancelada) continue;
      let ini = d;
      let movidaFeriado = null;
      if (e && e.novo_inicio) ini = deLocal(e.novo_inicio);
      // as visitas nunca mudam sozinhas de dia por causa de um feriado: quem decide é o diretor de manutenções
      else if (false && it.saltar_feriados && feriados.has(original)) {
        const nd = diaUtilSeguinte(d, feriados);
        ini = deLocal(isoDia(nd) + 'T' + hora(d));
        movidaFeriado = original;
      }
      if (ini < de || ini >= ate) continue;
      const dur = (e && e.nova_duracao_min) || it.duracao_min;
      out.push({
        chave: it.id + '|' + original,
        intervencao_id: it.id,
        jardim_id: it.jardim_id,
        data_original: original,
        inicio: ini,
        fim: somaMin(ini, dur),
        duracao_min: dur,
        equipa_id: (e && e.equipa_id) || it.equipa_id,
        viatura_id: (e && e.viatura_id) || it.viatura_id,
        pessoas: (e && e.pessoas) || it.pessoas || [],
        notas: (e && e.notas) || it.notas,
        repete: !!it.rrule,
        alterada: !!e,
        movidaFeriado,
      });
    }
  }
  out.sort((a, b) => a.inicio - b.inicio);
  return out;
}

// próximas N datas para pré-visualizar uma regra no formulário
export function proximasDatas(rrule, inicio, feriados, saltar, n = 8) {
  if (!rrule) return [{ data: inicio }];
  const r = regraRRule(rrule, inicio);
  const lista = [];
  r.all((d, i) => {
    if (i >= n) return false;
    lista.push(d);
    return true;
  });
  return lista.map((d) => {
    const iso = isoDia(d);
    void saltar;
    return { data: d, feriado: feriados.has(iso) ? iso : null };
  });
}
