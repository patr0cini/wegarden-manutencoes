// o Supabase devolve no máximo 1000 linhas por pedido: vai buscando por blocos até acabar
export async function todas(consulta, bloco = 1000) {
  const out = [];
  for (let i = 0; ; i += bloco) {
    const { data, error } = await consulta().range(i, i + bloco - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < bloco) return out;
  }
}

export function descarregarCSV(linhas, nome) {
  const csv = '﻿' + linhas.map((l) => l.map((c) => '"' + String(c ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = nome;
  a.click();
}
