// Guarda a aplicação no telemóvel para abrir sem rede.
// Páginas: rede primeiro, cópia guardada se não houver rede. Ficheiros da aplicação: cópia guardada primeiro.
const CACHE = 'wgm-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './icone-192.png', './logo-branco.svg', './folha.svg'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const mesmo = u.origin === self.location.origin;
  const fontes = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (!mesmo && !fontes) return; // dados (Supabase) e mapas: sempre da rede
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then((res) => { const c = res.clone(); caches.open(CACHE).then((x) => x.put('./index.html', c)); return res; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(r).then((guardado) => guardado || fetch(r).then((res) => {
    if (res.ok && (u.pathname.includes('/assets/') || fontes || /\.(png|svg|webmanifest)$/.test(u.pathname))) {
      const c = res.clone(); caches.open(CACHE).then((x) => x.put(r, c));
    }
    return res;
  })));
});
