"""Gera o sw.js com a lista de arquivos do app e uma versão calculada pelo conteúdo."""
import hashlib, json, pathlib, subprocess
root = pathlib.Path(__file__).parent
skip = {'sw.js', 'gerar-sw.py', 'README.md', '.nojekyll'}
# Só entra o que está no git: um arquivo ausente no site impediria o app de se guardar no aparelho
tracked = subprocess.run(['git', 'ls-files'], cwd=root, capture_output=True, text=True, check=True).stdout.split('\n')
files = sorted(f for f in tracked if f and pathlib.Path(f).name not in skip and 'LICENSE' not in f)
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
