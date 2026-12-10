import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const chave = import.meta.env.VITE_SUPABASE_KEY;

export const supabase = createClient(url, chave, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

// erro legível em português
export function mensagemErro(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/link_invalido/.test(m)) return 'Este link já não é válido. Pede o link novo ao escritório.';
  if (/data_fora_do_prazo/.test(m)) return 'Só é possível registar visitas das últimas duas semanas.';
  if (/jardim_invalido/.test(m)) return 'Jardim desconhecido.';
  if (/Failed to fetch|NetworkError/.test(m)) return 'Sem ligação à internet. Tenta outra vez quando tiveres rede.';
  if (/sem_permissao|row-level security/.test(m)) return 'Não tens permissão para esta ação.';
  return m;
}
