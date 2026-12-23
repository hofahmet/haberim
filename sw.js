const V = 'haberim-v10';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'dialogs.js', 'roleplay.js', 'dialogs.css', 'manifest.webmanifest', 'icons/icon-192.png',
  ...['01-havayolu', '02-ulasim', '03-konaklama', '04-yeme-icme', '05-alisveris', '06-eglence', '07-saglik', '08-hizmetler', '09-okul', '10-is', '11-ev', '12-sosyal'].map(f => `dialogs/${f}.txt`),
  'matematik.css', 'matematik.js', ...['program', 'dersler', 'okunus', 'terimler', 'kaliplar'].map(k => `matematik/${k}.json`)];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('.mp4')) return;
  const path = u.pathname;
  // makaleler: önce önbellek (çevrimdışı okuma); diğer her şey: önce ağ
  if (/\/data\/a\//.test(path)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const c = res.clone(); caches.open(V).then(x => x.put(e.request, c)); return res; })));
  } else {
    e.respondWith(fetch(e.request).then(res => { const c = res.clone(); caches.open(V).then(x => x.put(e.request, c)); return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
