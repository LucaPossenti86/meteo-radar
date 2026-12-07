// Meteo-Radar · ponte per il radar della Protezione Civile (Cloudflare Worker, piano gratuito).
//
// Perché serve: il servizio radar della Protezione Civile consegna le immagini da un deposito (Amazon S3)
// che non dà al browser il permesso di leggerle da un altro sito (CORS). Questo piccolo programma gira
// sui server di Cloudflare, scarica l'immagine per conto dell'app e la ripassa con il permesso giusto.
// Tiene una copia di ogni immagine già chiesta, così la Protezione Civile riceve una sola richiesta
// per immagine anche se l'app viene aperta molte volte.
//
// Indirizzi:
//   GET /ultimo           -> {"time": 1796669100000}   ora (ms UTC) dell'ultima immagine disponibile
//   GET /sri?t=<ms UTC>   -> immagine GeoTIFF della pioggia al suolo (SRI, mm/h), ora multipla di 5 minuti
//
// Dati: © Dipartimento della Protezione Civile, licenza CC BY 4.0 (va citata la fonte, l'app lo fa).

const API = 'https://radar-api.protezionecivile.it';
const ORIGINI = [
  'https://lucapossenti86.github.io',
  'http://localhost:8766',
  'http://127.0.0.1:8766',
];
const CINQUE_MIN = 5 * 60 * 1000;
const MAX_PASSATO = 30 * 24 * 3600 * 1000; // non oltre 30 giorni fa

function intestazioni(req, extra = {}) {
  const o = req.headers.get('Origin');
  const h = { 'Vary': 'Origin', ...extra };
  if (o && ORIGINI.includes(o)) {
    h['Access-Control-Allow-Origin'] = o;
    h['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
  }
  return h;
}
function errore(req, stato, testo, secondi = 60) {
  return new Response(testo, { status: stato, headers: intestazioni(req, {
    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=' + secondi }) });
}

async function ultimo(req, ctx) {
  const cache = caches.default, chiave = new Request(new URL('/ultimo', req.url).toString());
  let r = await cache.match(chiave);
  if (!r) {
    const a = await fetch(API + '/findLastProductByType?type=SRI');
    if (!a.ok) return errore(req, 502, 'Protezione Civile non raggiungibile', 30);
    const j = await a.json();
    const t = j && j.lastProducts && j.lastProducts[0] && j.lastProducts[0].time;
    if (!t) return errore(req, 502, 'Risposta inattesa', 30);
    r = new Response(JSON.stringify({ time: t }), { headers: {
      'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });
    ctx.waitUntil(cache.put(chiave, r.clone()));
  }
  return new Response(r.body, { headers: intestazioni(req, {
    'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' }) });
}

async function sri(req, ctx, t) {
  const ora = Date.now();
  if (!Number.isFinite(t) || t % CINQUE_MIN !== 0 || t > ora + CINQUE_MIN || t < ora - MAX_PASSATO)
    return errore(req, 400, 'Ora non valida: serve un multiplo di 5 minuti negli ultimi 30 giorni', 3600);
  const cache = caches.default, chiave = new Request(new URL('/sri?t=' + t, req.url).toString());
  let r = await cache.match(chiave);
  if (!r) {
    const a = await fetch(API + '/downloadProduct', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productType: 'SRI', productDate: t }) });
    if (!a.ok) return errore(req, a.status === 404 ? 404 : 502, 'Immagine non disponibile', 120);
    const { url, key } = await a.json();
    // il servizio arrotonda all'immagine disponibile: si accetta solo quella dell'ora chiesta
    if (!url || !key || !key.endsWith(nomeFile(t))) return errore(req, 404, 'Immagine non disponibile', 120);
    const b = await fetch(url);
    if (!b.ok) return errore(req, 502, 'Deposito non raggiungibile', 60);
    const recente = ora - t < 20 * 60 * 1000;
    r = new Response(b.body, { headers: {
      'Content-Type': 'image/tiff',
      // le immagini passate non cambiano più; quelle degli ultimi minuti si ricontrollano presto
      'Cache-Control': 'public, max-age=' + (recente ? 300 : 604800) } });
    ctx.waitUntil(cache.put(chiave, r.clone()));
  }
  const h = intestazioni(req, { 'Content-Type': 'image/tiff', 'Cache-Control': r.headers.get('Cache-Control') });
  return new Response(r.body, { headers: h });
}
function nomeFile(t) { // es. 07-12-2026-10-05.tif
  const d = new Date(t), z = n => String(n).padStart(2, '0');
  return `${z(d.getUTCDate())}-${z(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}-${z(d.getUTCHours())}-${z(d.getUTCMinutes())}.tif`;
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: intestazioni(req, { 'Access-Control-Max-Age': '86400' }) });
    if (req.method !== 'GET') return errore(req, 405, 'Solo GET');
    const u = new URL(req.url);
    try {
      if (u.pathname === '/ultimo') return await ultimo(req, ctx);
      if (u.pathname === '/sri') return await sri(req, ctx, Number(u.searchParams.get('t')));
      return errore(req, 404, 'Meteo-Radar: ponte radar. Indirizzi: /ultimo, /sri?t=<ms>', 3600);
    } catch (e) {
      return errore(req, 502, 'Errore del ponte', 30);
    }
  },
};
