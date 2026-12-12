import { supabase } from './supabase.js';

export const BALDE = 'indicacoes';

// endereço público de uma fotografia guardada no bucket
export function urlFoto(caminho) {
  return supabase.storage.from(BALDE).getPublicUrl(caminho).data.publicUrl;
}

// reduz a fotografia (as dos telemóveis têm 4–8 MB) para JPEG com 1600 px no lado maior
export async function reduzirFoto(ficheiro, lado = 1600) {
  const img = await new Promise((ok, falha) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = falha;
    i.src = URL.createObjectURL(ficheiro);
  });
  const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
}

export async function enviarFoto(ficheiro, jardimId) {
  const blob = await reduzirFoto(ficheiro);
  const caminho = `${jardimId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(BALDE).upload(caminho, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return caminho;
}

export const TIPOS = {
  pontual: { nome: 'Só num dia', ajuda: 'Aparece só na visita desse dia.' },
  ate_feita: { nome: 'Até estar feita', ajuda: 'Aparece em todas as visitas a partir dessa data, até a equipa a cumprir.' },
  recorrente: { nome: 'Em todas as visitas', ajuda: 'Repete-se em cada visita; a checklist recomeça sempre do zero.' },
};

// a indicação vale para a visita deste dia?
export function valeNoDia(i, dia) {
  const tipo = i.tipo || 'ate_feita';
  if (tipo === 'pontual') return i.a_partir_de === dia;
  if (tipo === 'recorrente') return (!i.a_partir_de || i.a_partir_de <= dia) && (!i.ate || dia <= i.ate);
  return !i.a_partir_de || i.a_partir_de <= dia;
}

// indicações abertas deste jardim que aparecem numa visita
export function indicacoesDaVisita(indicacoes, jardimId, dia) {
  return (indicacoes || []).filter((i) => i.jardim_id === jardimId && i.estado !== 'concluida' && i.estado !== 'cancelada' && valeNoDia(i, dia));
}

export function progresso(ind, hoje) {
  const t = ind.tarefas || ind.mnt_indicacao_tarefas || [];
  if ((ind.tipo || 'ate_feita') === 'recorrente') {
    const m = ind.mnt_indicacao_marcas || [];
    const ultima = m.map((x) => x.data).sort().pop();
    return ultima ? `Última visita marcada: ${ultima.slice(8, 10)}/${ultima.slice(5, 7)}` : 'Ainda sem visitas marcadas';
  }
  if (ind.tipo === 'pontual' && ind.estado === 'aberta' && hoje && ind.a_partir_de < hoje) return 'Não cumprida no dia';
  if (!t.length) return ind.feita_em ? 'Cumprida' : 'Sem checklist';
  return `${t.filter((x) => x.feita_em).length} de ${t.length} tarefas`;
}
