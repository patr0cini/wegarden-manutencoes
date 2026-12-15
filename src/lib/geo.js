import { supabase } from './supabase.js';

// procura coordenadas de uma morada (OpenStreetMap / Nominatim, uma de cada vez)
let ultimo = 0;
export async function geocodificar(morada) {
  const m = (morada || '').trim();
  if (!m) return null;
  const espera = 1100 - (Date.now() - ultimo);
  if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  ultimo = Date.now();
  try {
    const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=pt&addressdetails=1&q=' + encodeURIComponent(m);
    const r = await fetch(u, { headers: { 'Accept-Language': 'pt-PT' } });
    if (!r.ok) return null;
    const [x] = await r.json();
    if (!x) return null;
    const a = x.address || {};
    const concelho = a.municipality || a.city || a.town || a.county || null;
    return { lat: +x.lat, lng: +x.lon, concelho: concelho ? concelho.replace(/^Município de /, '') : null };
  } catch {
    return null;
  }
}

// grava coordenadas (e o concelho se ainda não houver) depois de mudar a morada
export async function localizarJardim(j, morada) {
  const g = await geocodificar(morada);
  if (!g) return null;
  const upd = { lat: g.lat, lng: g.lng };
  if (!j.concelho && g.concelho) upd.concelho = g.concelho;
  await supabase.from('mnt_jardins').update(upd).eq('id', j.id);
  return { ...upd };
}

export function distanciaKm(a, b) {
  const R = 6371;
  const r = (x) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
