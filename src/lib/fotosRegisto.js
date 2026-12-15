import { supabase } from './supabase.js';
import { reduzirFoto } from './indicacoes.js';

const BALDE = 'registos';

export function urlFotoRegisto(caminho) {
  return supabase.storage.from(BALDE).getPublicUrl(caminho).data.publicUrl;
}
export const momentoFoto = (c) => (/-antes\.jpg$/.test(c) ? 'antes' : /-depois\.jpg$/.test(c) ? 'depois' : '');

// pasta da equipa no armazenamento: sha256 do link (o link em si nunca fica à vista)
export async function pastaEquipa(token) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function enviarFotoRegisto(ficheiro, pasta, momento) {
  const blob = await reduzirFoto(ficheiro, 1400);
  const caminho = `${pasta}/${crypto.randomUUID()}-${momento}.jpg`;
  const { error } = await supabase.storage.from(BALDE).upload(caminho, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return caminho;
}
