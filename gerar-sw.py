"""Gera o sw.js com a lista de arquivos do app e uma versão calculada pelo conteúdo."""
import hashlib, json, pathlib, subprocess
root = pathlib.Path(__file__).parent
# notas.json muda quando o Claude grava uma nota: nunca entra no cache
skip = {'sw.js', 'gerar-sw.py', 'README.md', '.nojekyll', 'notas.json'}
# Só entra o que está no git: um arquivo ausente no site impediria o app de se guardar no aparelho
tracked = subprocess.run(['git', 'ls-files'], cwd=root, capture_output=True, text=True, check=True).stdout.split('\n')
files = sorted(f for f in tracked if f and not f.startswith(('inter/', 'cmp/')) and pathlib.Path(f).name not in skip and 'LICENSE' not in f)
h = hashlib.sha256()
for f in files:
    h.update(f.encode() + (root / f).read_bytes())
# O interlinear é grande: fica fora da instalação e é guardado conforme o uso
hi = hashlib.sha256()
for f in sorted(x for x in tracked if x.startswith('inter/')):
    hi.update(f.encode() + (root / f).read_bytes())
hc = hashlib.sha256()
for f in sorted(x for x in tracked if x.startswith('cmp/')):
    hc.update(f.encode() + (root / f).read_bytes())
(root / 'sw.js').write_text('''// Gerado por gerar-sw.py. Não edite à mão.
const CACHE = 'biblia-comentada-%s';
const INTER = 'bc-inter2-%s';
const CMP = 'bc-cmp-%s';
const FILES = %s;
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
  const data = new URL(e.request.url).pathname.match(/\\/(inter|cmp)\\//);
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
''' % (h.hexdigest()[:12], hi.hexdigest()[:12], hc.hexdigest()[:12], json.dumps(files, ensure_ascii=False)))
print(len(files), 'arquivos')
