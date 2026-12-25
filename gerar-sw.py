"""Gera o sw.js com a lista de arquivos do app e uma versão calculada pelo conteúdo."""
import hashlib, json, pathlib
root = pathlib.Path(__file__).parent
skip = {'sw.js', 'gerar-sw.py', 'README.md', '.nojekyll'}
files = sorted(p.relative_to(root).as_posix() for p in root.rglob('*')
               if p.is_file() and '.git' not in p.parts and p.name not in skip and 'LICENSE' not in p.name)
h = hashlib.sha256()
for f in files:
    h.update(f.encode() + (root / f).read_bytes())
(root / 'sw.js').write_text('''// Gerado por gerar-sw.py. Não edite à mão.
const CACHE = 'biblia-comentada-%s';
const FILES = %s;
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(['./', ...FILES].map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('biblia-comentada-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
''' % (h.hexdigest()[:12], json.dumps(files, ensure_ascii=False)))
print(len(files), 'arquivos')
