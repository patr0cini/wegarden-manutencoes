// Datas "de parede" de Lisboa. Guardamos horas locais sem fuso (timestamp sem tz)
// e, em JavaScript, representamo-las como Date em UTC com os mesmos números.
// Assim a repetição não salta uma hora nas mudanças de hora de verão/inverno.

export const DIAS_CURTOS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
export const DIAS_LONGOS = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const p2 = (n) => String(n).padStart(2, '0');

// "2026-12-10T11:00:00" -> Date UTC 2026-12-10 11:00
export function deLocal(s) {
  if (!s) return null;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
}

// Date UTC -> "2026-12-10T11:00:00"
export function paraLocal(d) {
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:00`;
}

export function isoDia(d) {
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

export function hora(d) {
  return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

// dia da semana 0 = segunda
export function diaSemana(d) {
  return (d.getUTCDay() + 6) % 7;
}

export function somaDias(d, n) {
  return new Date(d.getTime() + n * 86400000);
}

export function somaMin(d, n) {
  return new Date(d.getTime() + n * 60000);
}

// hoje em Lisboa, à meia-noite, no formato de parede
export function hojeLisboa() {
  const s = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
  return deLocal(s);
}

export function agoraLisboa() {
  const s = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Lisbon' }).replace(' ', 'T');
  return deLocal(s);
}

export function inicioSemana(d) {
  return somaDias(deLocal(isoDia(d)), -diaSemana(d));
}

export function dataLonga(d) {
  return `${DIAS_CURTOS[diaSemana(d)]}, ${d.getUTCDate()} ${MESES_CURTOS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function dataCurta(d) {
  return `${d.getUTCDate()} ${MESES_CURTOS[d.getUTCMonth()]}`;
}

export function numeroSemana(d) {
  const t = deLocal(isoDia(d));
  const qui = somaDias(t, 3 - diaSemana(t));
  const ano = new Date(Date.UTC(qui.getUTCFullYear(), 0, 4));
  return 1 + Math.round((qui - somaDias(ano, -diaSemana(ano))) / (7 * 86400000));
}

export function duracaoTexto(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h${m ? p2(m) : ''}` : `${m} min`;
}
