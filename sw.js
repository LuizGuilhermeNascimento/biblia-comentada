// Gerado por gerar-sw.py. Não edite à mão.
const CACHE = 'biblia-comentada-5b8e19383c44';
const FILES = ["app.js", "biblia/1ch.json", "biblia/1co.json", "biblia/1jn.json", "biblia/1ki.json", "biblia/1pe.json", "biblia/1sa.json", "biblia/1th.json", "biblia/1ti.json", "biblia/2ch.json", "biblia/2co.json", "biblia/2jn.json", "biblia/2ki.json", "biblia/2pe.json", "biblia/2sa.json", "biblia/2th.json", "biblia/2ti.json", "biblia/3jn.json", "biblia/act.json", "biblia/amo.json", "biblia/col.json", "biblia/dan.json", "biblia/deu.json", "biblia/ecc.json", "biblia/eph.json", "biblia/est.json", "biblia/exo.json", "biblia/ezk.json", "biblia/ezr.json", "biblia/gal.json", "biblia/gen.json", "biblia/hab.json", "biblia/hag.json", "biblia/heb.json", "biblia/hos.json", "biblia/isa.json", "biblia/jas.json", "biblia/jdg.json", "biblia/jer.json", "biblia/jhn.json", "biblia/job.json", "biblia/jol.json", "biblia/jon.json", "biblia/jos.json", "biblia/jud.json", "biblia/lam.json", "biblia/lev.json", "biblia/luk.json", "biblia/mal.json", "biblia/mat.json", "biblia/mic.json", "biblia/mrk.json", "biblia/nam.json", "biblia/neh.json", "biblia/num.json", "biblia/oba.json", "biblia/phm.json", "biblia/php.json", "biblia/pro.json", "biblia/psa.json", "biblia/rev.json", "biblia/rom.json", "biblia/rut.json", "biblia/sng.json", "biblia/tit.json", "biblia/zec.json", "biblia/zep.json", "fontes/figtree-latin-wght-normal.woff2", "fontes/literata-latin-opsz-italic.woff2", "fontes/literata-latin-opsz-normal.woff2", "icones/180.png", "icones/192.png", "icones/512.png", "index.html", "manifest.webmanifest", "nucleo.js", "offline.js", "pdfjs/pdf.min.js", "pdfjs/pdf.worker.min.js"];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(['./', ...FILES].map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('biblia-comentada-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
