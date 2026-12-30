// Gerado por gerar-sw.py. Não edite à mão.
const CACHE = 'biblia-comentada-b508feaf2f7d';
const INTER = 'bc-inter2-fadaaef9c999';
const CMP = 'bc-cmp-e8ddbadabd03';
const FILES = ["app.js", "biblia/1ch.json", "biblia/1co.json", "biblia/1jn.json", "biblia/1ki.json", "biblia/1pe.json", "biblia/1sa.json", "biblia/1th.json", "biblia/1ti.json", "biblia/2ch.json", "biblia/2co.json", "biblia/2jn.json", "biblia/2ki.json", "biblia/2pe.json", "biblia/2sa.json", "biblia/2th.json", "biblia/2ti.json", "biblia/3jn.json", "biblia/act.json", "biblia/amo.json", "biblia/col.json", "biblia/dan.json", "biblia/deu.json", "biblia/ecc.json", "biblia/eph.json", "biblia/est.json", "biblia/exo.json", "biblia/ezk.json", "biblia/ezr.json", "biblia/gal.json", "biblia/gen.json", "biblia/hab.json", "biblia/hag.json", "biblia/heb.json", "biblia/hos.json", "biblia/isa.json", "biblia/jas.json", "biblia/jdg.json", "biblia/jer.json", "biblia/jhn.json", "biblia/job.json", "biblia/jol.json", "biblia/jon.json", "biblia/jos.json", "biblia/jud.json", "biblia/lam.json", "biblia/lev.json", "biblia/luk.json", "biblia/mal.json", "biblia/mat.json", "biblia/mic.json", "biblia/mrk.json", "biblia/nam.json", "biblia/neh.json", "biblia/num.json", "biblia/oba.json", "biblia/phm.json", "biblia/php.json", "biblia/pro.json", "biblia/psa.json", "biblia/rev.json", "biblia/rom.json", "biblia/rut.json", "biblia/sng.json", "biblia/tit.json", "biblia/zec.json", "biblia/zep.json", "fontes/figtree-latin-wght-normal.woff2", "fontes/fraunces-latin-soft-italic.woff2", "fontes/fraunces-latin-soft-normal.woff2", "fontes/literata-latin-opsz-italic.woff2", "fontes/literata-latin-opsz-normal.woff2", "icones/180.png", "icones/192.png", "icones/32.png", "icones/512.png", "index.html", "kjv/1ch.json", "kjv/1co.json", "kjv/1jn.json", "kjv/1ki.json", "kjv/1pe.json", "kjv/1sa.json", "kjv/1th.json", "kjv/1ti.json", "kjv/2ch.json", "kjv/2co.json", "kjv/2jn.json", "kjv/2ki.json", "kjv/2pe.json", "kjv/2sa.json", "kjv/2th.json", "kjv/2ti.json", "kjv/3jn.json", "kjv/act.json", "kjv/amo.json", "kjv/col.json", "kjv/dan.json", "kjv/deu.json", "kjv/ecc.json", "kjv/eph.json", "kjv/est.json", "kjv/exo.json", "kjv/ezk.json", "kjv/ezr.json", "kjv/gal.json", "kjv/gen.json", "kjv/hab.json", "kjv/hag.json", "kjv/heb.json", "kjv/hos.json", "kjv/isa.json", "kjv/jas.json", "kjv/jdg.json", "kjv/jer.json", "kjv/jhn.json", "kjv/job.json", "kjv/jol.json", "kjv/jon.json", "kjv/jos.json", "kjv/jud.json", "kjv/lam.json", "kjv/lev.json", "kjv/luk.json", "kjv/mal.json", "kjv/mat.json", "kjv/mic.json", "kjv/mrk.json", "kjv/nam.json", "kjv/neh.json", "kjv/num.json", "kjv/oba.json", "kjv/phm.json", "kjv/php.json", "kjv/pro.json", "kjv/psa.json", "kjv/rev.json", "kjv/rom.json", "kjv/rut.json", "kjv/sng.json", "kjv/tit.json", "kjv/zec.json", "kjv/zep.json", "manifest.webmanifest", "nucleo.js", "offline.js", "pdfjs/pdf.min.js", "pdfjs/pdf.worker.min.js"];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(['./', ...FILES].map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => (k.startsWith('biblia-comentada-') || k.startsWith('bc-inter') || k.startsWith('bc-cmp-')) && k !== CACHE && k !== INTER && k !== CMP);
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
  // Sem await: recarregar a página depende de a ativação já ter terminado
  if (old.some(k => k.startsWith('biblia-comentada-'))) refresh();
})()));
// Páginas antigas não sabem se atualizar: se não responderem, são recarregadas daqui
async function refresh() {
  for (const c of await self.clients.matchAll({ type: 'window' })) {
    const ok = await new Promise(r => { const m = new MessageChannel(); m.port1.onmessage = () => r(true); setTimeout(() => r(false), 1500); c.postMessage('nova-versao', [m.port2]); });
    if (!ok) c.navigate(c.url).catch(() => {});
  }
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const data = new URL(e.request.url).pathname.match(/\/(inter|cmp)\//);
  if (data) {
    e.respondWith(caches.open(data[1] === 'cmp' ? CMP : INTER).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(new Request(e.request.url, { cache: 'reload' }));
      if (r.ok) await c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
