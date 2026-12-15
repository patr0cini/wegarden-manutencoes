// Compara a expansão da plataforma com as datas reais do Teamup (7 dez 2026 a 31 mar 2027).
import { readFileSync } from 'node:fs';
import { expandir, lerRegra, escreverRegra, resumoRegra, cortarRegra } from '../src/lib/recorrencia.js';
import { deLocal } from '../src/lib/datas.js';
import assert from 'node:assert/strict';

const dados = JSON.parse(readFileSync(new URL('dados_teamup.json', 'file://' + process.cwd() + '/tests/')));
const porSerie = Object.fromEntries(dados.intervencoes.map((i) => [String(i.teamup_series_id), i]));

// datas observadas no Teamup (MMDD)
const teamup = {
  1856756774: ['1215', '1229', '0112', '0126', '0209', '0223', '0309', '0323'],
  1856757146: ['1207', '1214', '1221', '1228', '0104', '0111', '0118', '0125', '0201', '0208', '0215', '0222', '0301', '0308', '0315', '0322', '0329'],
  1885404715: ['0106', '0203', '0303'],
  1952507130: ['1208', '1215', '1222', '1229', '0105', '0112', '0119', '0126', '0202', '0209', '0216', '0223', '0302', '0309', '0316', '0323', '0330'],
  1970134992: ['1210', '1224', '0107', '0121', '0204', '0218', '0304', '0318'],
  2118065281: ['1208', '1215', '1222', '1229', '0105', '0112', '0119', '0126', '0202', '0209', '0216', '0223', '0302', '0309', '0316', '0323', '0330'],
  2149236315: ['1207', '1211', '1214', '1218', '1221', '1225', '1228', '0101', '0104', '0108', '0111', '0115', '0118', '0122', '0125', '0129', '0201', '0205', '0208', '0212', '0215', '0219', '0222', '0226', '0301', '0305', '0308', '0312', '0315', '0319', '0322', '0326', '0329'],
  2057733769: ['1216', '1230', '0113', '0127', '0210', '0224', '0310', '0324'],
  2162874708: ['1215', '1229', '0112', '0126', '0209', '0223', '0309', '0323'],
  2187235373: ['1210', '1217', '1224', '1231', '0107', '0114', '0121', '0128', '0204', '0211', '0218', '0225', '0304', '0311', '0318', '0325'],
  2213018702: ['1207'],
  1937484399: ['1218', '0101', '0115', '0129', '0212', '0226', '0312', '0326'],
};

const de = deLocal('2026-12-07');
const ate = deLocal('2027-04-01');
let falhas = 0;
for (const [sid, esperado] of Object.entries(teamup)) {
  const it = porSerie[sid];
  assert.ok(it, 'série em falta ' + sid);
  const got = expandir([it], [], new Set(), de, ate).map((v) => v.data_original.slice(5).replace('-', ''));
  const ok = JSON.stringify(got) === JSON.stringify(esperado);
  if (!ok) { falhas++; console.log('DIFERENTE', sid, it.rrule, '\n  plataforma', got.join(','), '\n  teamup    ', esperado.join(',')); }
}
// Templo: 5 dias por semana, 83 visitas na janela
const templo = expandir([porSerie['2190681673']], [], new Set(), de, ate);
assert.equal(templo.length, 83);

// total de visitas na janela, todas as séries
const todas = expandir(dados.intervencoes, [], new Set(), de, ate);
console.log('visitas na janela:', todas.length);

// ida e volta regra <-> formulário
for (const it of dados.intervencoes.filter((i) => i.rrule)) {
  const ini = deLocal(it.inicio);
  const r = lerRegra(it.rrule, ini);
  const volta = escreverRegra(r, ini);
  const a = expandir([it], [], new Set(), de, ate).map((v) => v.data_original).join();
  const b = expandir([{ ...it, rrule: volta }], [], new Set(), de, ate).map((v) => v.data_original).join();
  if (a !== b) { falhas++; console.log('IDA E VOLTA', it.rrule, '->', volta); }
}

// exceções: cancelar uma, mudar outra
const jm = porSerie['1970134992'];
const ex = [
  { intervencao_id: jm.id, data_original: '2026-12-24', cancelada: true },
  { intervencao_id: jm.id, data_original: '2027-01-07', novo_inicio: '2027-01-08T09:00:00', cancelada: false },
];
const comEx = expandir([jm], ex, new Set(), de, deLocal('2027-01-20'));
assert.deepEqual(comEx.map((v) => v.inicio.toISOString().slice(0, 16)), ['2026-12-10T08:15', '2027-01-08T09:00']);

// feriados: a visita fica no próprio dia, mesmo com a opção antiga ligada
const fer = new Set(['2026-12-25']);
const mv = expandir([{ ...porSerie['2149236315'], saltar_feriados: true }], [], fer, deLocal('2026-12-21'), deLocal('2026-12-29'));
assert.ok(mv.some((v) => v.inicio.toISOString().slice(0, 10) === '2026-12-25'));
assert.ok(mv.every((v) => !v.movidaFeriado));

// cortar série
assert.equal(cortarRegra('FREQ=WEEKLY;INTERVAL=2', deLocal('2027-01-07')), 'FREQ=WEEKLY;INTERVAL=2;UNTIL=20270106T235959Z');
const cortada = expandir([{ ...jm, rrule: cortarRegra(jm.rrule, deLocal('2027-01-07')) }], [], new Set(), de, ate);
assert.equal(cortada.length, 2);

console.log(resumoRegra(lerRegra('FREQ=WEEKLY;INTERVAL=2;BYDAY=TH', deLocal('2026-12-10')), deLocal('2026-12-10')));
console.log(resumoRegra(lerRegra('FREQ=MONTHLY;BYDAY=1WE', deLocal('2025-06-04')), deLocal('2025-06-04')));
console.log(resumoRegra(lerRegra('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', deLocal('2026-10-19')), deLocal('2026-10-19')));
if (falhas) { console.log(falhas, 'falhas'); process.exit(1); }
console.log('OK');
