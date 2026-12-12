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

// uma indicação aparece numa visita se estiver aberta, for do jardim e já tiver começado
export function indicacoesDaVisita(indicacoes, jardimId, dia) {
  return (indicacoes || []).filter((i) => i.jardim_id === jardimId && i.estado !== 'concluida' && i.estado !== 'cancelada' && (!i.a_partir_de || i.a_partir_de <= dia));
}

export function progresso(ind) {
  const t = ind.tarefas || ind.mnt_indicacao_tarefas || [];
  if (!t.length) return ind.feita_em ? 'Cumprida' : 'Sem checklist';
  return `${t.filter((x) => x.feita_em).length} de ${t.length} tarefas`;
}
