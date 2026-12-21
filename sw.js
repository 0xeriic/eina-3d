// Al cambiar css/, js/ o maqueta/: sube el número aquí, en index.html (?v=) y en DV de js/app.js.
// Eina 3D: la página y sus librerías quedan guardadas para abrir rápido aunque haya poca cobertura.
const VERSION = 'eina3d-v9';
const V = '?v=9';
const CORE = ['./', './index.html', './css/app.css' + V, './js/app.js' + V,
  ...['campus.json', 'circulacion.json', 'aulas.json', 'pasillos.json', 'ejemplo.txt'].map(f => './maqueta/' + f + V),
  './manifest.webmanifest', './icon-192.png', './icon-512.png'];
const LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js',
  'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/utils/BufferGeometryUtils.js',
  'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js'
];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(CORE);
    await Promise.all(LIBS.map(u => fetch(u, {mode: 'cors'}).then(r => { if (r.ok) return c.put(u, r); }).catch(() => {})));
  })());
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // la página: primero la red (para recibir actualizaciones), si no hay, la copia guardada
  if (req.mode === 'navigate' || (url.origin === location.origin && /\/(index\.html)?$/.test(url.pathname))) {
    e.respondWith((async () => {
      const net = fetch(req).then(async r => {
        if (r.ok) { const c = await caches.open(VERSION); await c.put('./index.html', r.clone()); }
        return r;
      });
      e.waitUntil(net.catch(() => {}));
      const saved = async () => (await caches.match('./index.html')) || (await caches.match('./'));
      try {
        // con poca cobertura no se espera más de 2,5 s: se abre la copia guardada
        const r = await Promise.race([net, new Promise(ok => setTimeout(ok, 2500))]);
        return r || (await saved()) || await net;
      } catch (err) { return (await saved()) || Response.error(); }
    })());
    return;
  }
  // horarios (data/*.json): primero la red, para tener siempre los de anoche; sin red, la copia guardada
  if (url.origin === location.origin && url.pathname.includes('/data/')) {
    e.respondWith((async () => {
      try {
        const r = await fetch(req, {cache: 'no-cache'});
        if (r.ok) { const c = await caches.open(VERSION); c.put(req, r.clone()); }
        return r;
      } catch (err) { return (await caches.match(req)) || Response.error(); }
    })());
    return;
  }
  // librerías, fuentes e iconos: primero la copia guardada
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r.ok || r.type === 'opaque') { const c = await caches.open(VERSION); c.put(req, r.clone()); }
      return r;
    } catch (err) { return Response.error(); }
  })());
});
