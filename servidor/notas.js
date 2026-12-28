// Servidor das notas do Bíblia Comentada (Cloudflare Worker, um arquivo só).
// Guarda a chave do Notion e fala com a base Notas da Bíblia em nome do app.
// Variáveis do Worker:
//   NOTION_TOKEN   segredo: chave da integração do Notion
//   APP_KEY        segredo: a mesma chave colada em Ajustes no app
//   DATABASE_ID    id da base Notas da Bíblia
//   ALLOWED_ORIGIN endereço do app, ex.: https://luizguilhermenascimento.github.io
// Armazenamento (opcional, para as traduções importadas):
//   TRADUCOES      ligação a um namespace KV. Guarda o texto das traduções, que só sai com a chave do app
// Rotas (todas pedem o cabeçalho X-App-Key):
//   GET /notas            todas as notas
//   POST /notas           cria uma nota
//   PATCH /notas/:id      muda uma nota
//   DELETE /notas/:id     manda uma nota para a lixeira do Notion
//   GET /traducoes        lista as traduções guardadas (id e nome)
//   GET /traducoes/:id    uma tradução inteira
//   PUT /traducoes/:id    guarda uma tradução
//   DELETE /traducoes/:id apaga uma tradução
const NOTION = 'https://api.notion.com/v1/';
// Cor do destaque: chave no app e nome na base do Notion
const CORES = { gray: 'Cinza', yellow: 'Amarelo', green: 'Verde', blue: 'Azul', pink: 'Rosa', orange: 'Laranja' };
const COR_DO_NOME = Object.fromEntries(Object.entries(CORES).map(([k, v]) => [v, k]));

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    // Tolera aspas, espaços e barra no fim do valor colado no painel; sem valor, usa o endereço do app
    const allowed = String(env.ALLOWED_ORIGIN || 'https://luizguilhermenascimento.github.io').split(',')
      .map(s => s.trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '').toLowerCase()).filter(Boolean);
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin.toLowerCase()) ? origin : allowed[0] || 'null',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      // O Safari do iPhone acrescenta Cache-Control e Pragma a alguns pedidos; sem liberar esses
      // cabeçalhos, a checagem de CORS falha e o app vê só "sem conexão"
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Key, Cache-Control, Pragma',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin'
    };
    const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    // Diagnóstico sem chave: mostra só a configuração pública, nunca as notas nem os segredos
    if (req.method === 'GET' && new URL(req.url).pathname.replace(/\/+$/, '') === '/saude') {
      return out({ versao: '28/12/2026, traduções', origensLiberadas: allowed, origemDoPedido: origin || null, temChaveDoApp: !!env.APP_KEY, temChaveDoNotion: !!env.NOTION_TOKEN, temBase: !!env.DATABASE_ID, temArmazenamento: !!env.TRADUCOES });
    }
    if (!env.APP_KEY) return out({ erro: 'o servidor está sem configuração' }, 500);
    if (!same((req.headers.get('X-App-Key') || '').trim(), String(env.APP_KEY).trim())) return out({ erro: 'chave do app errada' }, 401);
    const t = new URL(req.url).pathname.match(/^\/traducoes(?:\/([\w-]{1,60}))?\/?$/);
    if (t) return traducoes(req, env, t[1], out);
    if (!env.NOTION_TOKEN || !env.DATABASE_ID) return out({ erro: 'o servidor está sem configuração' }, 500);
    const m = new URL(req.url).pathname.match(/^\/notas(?:\/([0-9a-f-]{32,36}))?\/?$/i);
    if (!m) return out({ erro: 'caminho desconhecido' }, 404);
    const id = m[1];
    try {
      if (req.method === 'GET' && !id) return out({ notas: await list(env) });
      if ((req.method === 'POST' && !id) || (req.method === 'PATCH' && id)) {
        const n = check(await req.json().catch(() => null));
        if (!n) return out({ erro: 'nota inválida' }, 400);
        if (!id) return out(fromPage(await notion(env, 'pages', 'POST', { parent: { database_id: env.DATABASE_ID }, properties: props(n, true) })), 201);
        await own(env, id);
        return out(fromPage(await notion(env, 'pages/' + id, 'PATCH', { properties: props(n, false) })));
      }
      if (req.method === 'DELETE' && id) {
        const p = await own(env, id, true);
        if (p && !p.archived && !p.in_trash) await notion(env, 'pages/' + id, 'PATCH', { archived: true });
        return out({ ok: true });
      }
      return out({ erro: 'método não aceito' }, 405);
    } catch (e) {
      return out({ erro: e.message || 'falha no Notion' }, e.status === 404 ? 404 : 502);
    }
  }
};

// Traduções importadas no app, guardadas no KV. O texto nunca sai sem a chave do app.
// Cada uma é um valor só: {name, livros: {GEN: "<capítulos em JSON>", ...}}
const LIVROS = 'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' ');
async function traducoes(req, env, id, out) {
  if (!env.TRADUCOES) return out({ erro: 'o servidor está sem o armazenamento TRADUCOES' }, 500);
  const kv = env.TRADUCOES;
  if (req.method === 'GET' && !id) {
    const lista = [];
    let cursor;
    do {
      const r = await kv.list({ prefix: 'tr:', cursor });
      for (const k of r.keys) lista.push({ id: k.name.slice(3), name: k.metadata?.name || k.name.slice(3), tam: k.metadata?.tam || 0 });
      cursor = r.list_complete ? null : r.cursor;
    } while (cursor);
    return out({ traducoes: lista });
  }
  if (!id) return out({ erro: 'método não aceito' }, 405);
  if (req.method === 'GET') {
    const v = await kv.get('tr:' + id);
    if (v == null) return out({ erro: 'tradução não encontrada' }, 404);
    return new Response(v, { headers: out({}).headers });
  }
  if (req.method === 'PUT') {
    const txt = await req.text();
    if (txt.length > 24e6) return out({ erro: 'tradução grande demais' }, 413);
    let j;
    try { j = JSON.parse(txt); } catch { return out({ erro: 'tradução inválida' }, 400); }
    const name = typeof j?.name === 'string' ? j.name.trim().slice(0, 120) : '';
    const livros = {};
    for (const k of LIVROS) if (typeof j?.livros?.[k] === 'string') livros[k] = j.livros[k];
    if (!name || !Object.keys(livros).length) return out({ erro: 'tradução inválida' }, 400);
    const valor = JSON.stringify({ name, livros });
    await kv.put('tr:' + id, valor, { metadata: { name, tam: valor.length } });
    return out({ ok: true, id, name });
  }
  if (req.method === 'DELETE') {
    await kv.delete('tr:' + id);
    return out({ ok: true });
  }
  return out({ erro: 'método não aceito' }, 405);
}

// Comparação em tempo constante, para a chave não vazar pelo tempo de resposta
function same(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

async function notion(env, path, method = 'GET', body) {
  const r = await fetch(NOTION + path, {
    method,
    headers: { Authorization: 'Bearer ' + env.NOTION_TOKEN, 'Notion-Version': '2022-06-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(r.status === 404 ? 'o Notion não achou a base ou a nota; confira se a base está compartilhada com a integração' : r.status === 401 ? 'a chave do Notion foi recusada' : 'o Notion respondeu ' + r.status + (j.message ? ': ' + j.message : ''));
    e.status = r.status;
    throw e;
  }
  return j;
}

const bare = s => String(s || '').replace(/-/g, '').toLowerCase();

// Só mexe em páginas da base das notas
async function own(env, id, gone) {
  let p;
  try { p = await notion(env, 'pages/' + id); }
  catch (e) { if (gone && e.status === 404) return null; throw e; }
  if (bare(p.parent?.database_id) !== bare(env.DATABASE_ID)) { const e = new Error('esta página não é da base de notas'); e.status = 404; throw e; }
  return p;
}

async function list(env) {
  const all = [];
  let cursor;
  do {
    const r = await notion(env, 'databases/' + env.DATABASE_ID + '/query', 'POST', { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    for (const p of r.results) all.push(fromPage(p));
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return all;
}

const text = a => (a || []).map(x => x.plain_text ?? x.text?.content ?? '').join('');
const chunks = s => { s = String(s || ''); const r = []; for (let i = 0; i < s.length && r.length < 100; i += 2000) r.push({ type: 'text', text: { content: s.slice(i, i + 2000) } }); return r; };

// "16-18, 20" vira [16, 17, 18, 20]
function verses(s) {
  const v = [];
  for (const part of String(s).split(/[,;\s]+/)) {
    const m = part.match(/^(\d+)(?:[-–](\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = Math.min(+(m[2] || m[1]), a + 200);
    for (let i = a; i <= b && v.length < 300; i++) v.push(i);
  }
  return [...new Set(v)].sort((a, b) => a - b);
}

function fromPage(p) {
  const P = p.properties || {};
  return {
    id: p.id,
    app: text(P['ID no app']?.rich_text),
    b: text(P['Livro']?.rich_text).trim().toUpperCase(),
    c: P['Capítulo']?.number ?? null,
    v: verses(text(P['Versículos']?.rich_text)),
    t: text(P['Texto']?.rich_text),
    d: Date.parse(P['Data']?.date?.start || '') || Date.parse(p.created_time) || 0,
    tr: P['Tradução']?.select?.name || 'blivre',
    src: P['Origem']?.select?.name === 'Claude' ? 'claude' : 'app',
    cor: COR_DO_NOME[P['Cor']?.select?.name] || 'gray'
  };
}

function check(n) {
  if (!n || typeof n !== 'object') return null;
  const ok = /^[1-3A-Z]{3}$/.test(n.b) && Number.isInteger(n.c) && n.c >= 1 && n.c <= 150 &&
    Array.isArray(n.v) && n.v.length >= 1 && n.v.length <= 300 && n.v.every(x => Number.isInteger(x) && x >= 1 && x <= 200) &&
    typeof n.t === 'string' && n.t.length <= 190000 && Number.isFinite(n.d) &&
    /^[\w-]{1,60}$/.test(n.tr || 'blivre');
  if (!ok) return null;
  return { b: n.b, c: n.c, v: [...new Set(n.v)].sort((a, b) => a - b), t: n.t.trim(), d: n.d, tr: n.tr || 'blivre', src: n.src === 'claude' ? 'claude' : 'app', cor: CORES[n.cor] ? n.cor : 'gray', app: String(n.app || '').slice(0, 60), ref: String(n.ref || '').slice(0, 200) };
}

function props(n, create) {
  const p = {
    'Referência': { title: chunks(n.ref || n.b + ' ' + n.c + ':' + n.v.join(',')) },
    'Texto': { rich_text: chunks(n.t) },
    'Livro': { rich_text: chunks(n.b) },
    'Capítulo': { number: n.c },
    'Versículos': { rich_text: chunks(n.v.join(',')) },
    'Data': { date: { start: new Date(n.d).toISOString() } },
    'Tradução': { select: { name: n.tr } },
    'Cor': { select: { name: CORES[n.cor] } }
  };
  if (create) {
    p['Origem'] = { select: { name: n.src === 'claude' ? 'Claude' : 'App' } };
    p['ID no app'] = { rich_text: chunks(n.app) };
  }
  return p;
}
