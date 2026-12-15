import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { hora } from '../lib/datas.js';
import { localizarJardim } from '../lib/geo.js';

// mapa com as visitas do dia, numeradas por equipa na ordem da hora
export default function MapaVisitas({ visitas, ref_, estado, abrir, equipaDe }) {
  const caixa = useRef(null);
  const mapa = useRef(null);
  const [aLocalizar, setALocalizar] = useState(null);
  const [extra, setExtra] = useState({}); // coordenadas acabadas de encontrar

  const coord = (jid) => extra[jid] || (ref_.jardim[jid]?.lat != null ? { lat: ref_.jardim[jid].lat, lng: ref_.jardim[jid].lng } : null);
  const comLocal = visitas.filter((v) => coord(v.jardim_id));
  const semLocal = [...new Set(visitas.filter((v) => !coord(v.jardim_id)).map((v) => v.jardim_id))];
  const semMorada = semLocal.filter((id) => !ref_.jardim[id]?.morada);

  useEffect(() => {
    if (!caixa.current) return;
    if (!mapa.current) {
      mapa.current = L.map(caixa.current, { scrollWheelZoom: false }).setView([38.85, -9.25], 10);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa.current);
    }
    const m = mapa.current;
    m.eachLayer((l) => { if (!(l instanceof L.TileLayer)) m.removeLayer(l); });
    const porEquipa = {};
    for (const v of [...comLocal].sort((a, b) => a.inicio - b.inicio)) (porEquipa[v.equipa_id || 'sem'] ||= []).push(v);
    const pontos = [];
    for (const lista of Object.values(porEquipa)) {
      const cor = equipaDe(lista[0]).cor || '#555';
      L.polyline(lista.map((v) => [coord(v.jardim_id).lat, coord(v.jardim_id).lng]), { color: cor, weight: 3, opacity: 0.6, dashArray: '6 6' }).addTo(m);
      lista.forEach((v, i) => {
        const c = coord(v.jardim_id);
        pontos.push([c.lat, c.lng]);
        const icone = L.divIcon({ className: 'pino-wrap', html: `<span class="pino ${estado(v)}" style="--cor:${cor}">${i + 1}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
        const mk = L.marker([c.lat, c.lng], { icon: icone, title: ref_.jardim[v.jardim_id]?.nome }).addTo(m);
        mk.bindTooltip(`<b>${hora(v.inicio)}–${hora(v.fim)}</b> ${ref_.jardim[v.jardim_id]?.nome || ''}<br>${equipaDe(v).nome}`);
        mk.on('click', () => abrir(v));
      });
    }
    if (pontos.length) m.fitBounds(pontos, { padding: [40, 40], maxZoom: 14 });
    setTimeout(() => m.invalidateSize(), 50);
  }, [visitas, extra]);

  useEffect(() => () => { mapa.current?.remove(); mapa.current = null; }, []);

  async function localizarTodos() {
    const lista = semLocal.filter((id) => ref_.jardim[id]?.morada);
    for (let i = 0; i < lista.length; i++) {
      setALocalizar(`${i + 1} de ${lista.length}`);
      const j = ref_.jardim[lista[i]];
      const r = await localizarJardim(j, j.morada);
      if (r) setExtra((x) => ({ ...x, [j.id]: r }));
    }
    setALocalizar(null);
    ref_.recarregar();
  }

  return (
    <>
      <div ref={caixa} className="mapa-visitas" />
      {!visitas.length && <p className="mudo">Sem visitas neste dia.</p>}
      {semLocal.length > 0 && (
        <div className="aviso-caixa">
          {semLocal.length} jardi{semLocal.length > 1 ? 'ns' : 'm'} deste dia não aparece{semLocal.length > 1 ? 'm' : ''} no mapa: {semLocal.map((id) => ref_.jardim[id]?.nome).join(', ')}.
          {semMorada.length > 0 && <> {semMorada.length} sem morada — preencher em Clientes e jardins ou na janela da visita.</>}
          {semLocal.length > semMorada.length && <> <button className="btn peq" onClick={localizarTodos} disabled={!!aLocalizar}>{aLocalizar ? 'A localizar ' + aLocalizar + '…' : 'Localizar pela morada'}</button></>}
        </div>
      )}
      <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Os números seguem a ordem das visitas de cada equipa. Clica num ponto para abrir a visita.</p>
    </>
  );
}
