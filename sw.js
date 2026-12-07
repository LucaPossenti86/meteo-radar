// Fase 7 — funzionamento senza rete (solo sulla pagina pubblicata, non con il doppio clic sul PC).
// La pagina, i suoi file e lo sfondo della mappa già visto restano nel telefono.
// I dati meteo NON passano di qui: stanno già nella memoria della pagina (IndexedDB) con l'ora.
// Quando cambia ?v= in index.html, cambiare anche VERSIONE qui sotto.
const VERSIONE = 38;
const CASSA = 'mr-pagina-' + VERSIONE;
// Sfondo della mappa. Fino alla versione 19 le tessere si salvavano "a scatola chiusa" e il browser
// ne contava ognuna come circa 8 MB (anche GB sul telefono): quella vecchia cassa si butta via.
// Ora le tessere arrivano "in chiaro" (crossOrigin) e contano per quello che pesano davvero (20-40 KB).
const CASSA_MAPPA = 'mr-sfondo-2';
const CASSE_VECCHIE = ['mr-sfondo'];
const MAX_TESSERE = 500; // pezzi di sfondo della mappa tenuti (circa 15 MB al massimo)
const PAESI = ['IT', 'FR', 'CH', 'AT', 'SI', 'DE', 'ES', 'HR', 'GR', 'GB'];
const v = '?v=' + VERSIONE;
const PAGINA = ['./', 'index.html', 'manifest.webmanifest', 'icone/icona-192.png', 'icone/favicon-32.png',
  'css/stile.css' + v,
  'css/font/InterVariable.woff2',
  ...['paesi', 'stazioni', 'stazioni_vicine', 'valanghe_IT'].map(f => 'dati/' + f + '.js' + v),
  ...['simboli', 'previsione', 'meteo', 'quota', 'stazioni', 'correzione', 'scheda', 'confronto', 'ricerca', 'preferiti', 'mappa', 'aspetto'].map(f => 'js/' + f + '.js' + v),
  ...PAESI.flatMap(p => ['dati/regioni/' + p + '.js' + v, 'dati/luoghi/' + p + '.js' + v]),
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/uplot@1.6.31/dist/uPlot.min.css', 'https://unpkg.com/uplot@1.6.31/dist/uPlot.iife.min.js',
];
const PER_STRADA = ['dati/cerca_IT.js']; // grande (3 MB): si tiene solo dopo la prima ricerca

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CASSA).then(c => c.addAll(PAGINA.map(u => new Request(u, { mode: u.startsWith('http') ? 'cors' : 'same-origin' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => (n.startsWith('mr-pagina-') && n !== CASSA) || CASSE_VECCHIE.includes(n)).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

let tagliando = false;
async function tagliaSfondo() {
  if (tagliando) return;
  tagliando = true;
  try {
    const c = await caches.open(CASSA_MAPPA);
    const k = await c.keys();
    for (let i = 0; i < k.length - MAX_TESSERE; i++) await c.delete(k[i]); // i più vecchi escono
  } catch (e) { /* si riprova alla prossima tessera */ }
  tagliando = false;
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // sfondo della mappa: prima quello salvato, se no dalla rete (e si salva)
  if (u.hostname === 'tile.openstreetmap.org') {
    e.respondWith(caches.open(CASSA_MAPPA).then(async c => {
      const m = await c.match(r);
      if (m) return m;
      const ris = await fetch(r);
      // solo tessere "in chiaro": quelle a scatola chiusa (opaque) pesano 8 MB l'una per il browser
      if (ris.ok && ris.type !== 'opaque') { c.put(r, ris.clone()).then(tagliaSfondo).catch(() => null); }
      return ris;
    }));
    return;
  }
  // la pagina: prima la rete (così si vede sempre l'ultima versione), senza rete quella salvata.
  // Solo la pagina dell'app (la cartella o index.html): le altre pagine della cartella (confronti/, mockup/)
  // non devono finire salvate al posto dell'app (successo fino alla v36).
  const scope = new URL(self.registration.scope);
  const paginaApp = u.origin === scope.origin && (u.pathname === scope.pathname || u.pathname === scope.pathname + 'index.html');
  if (r.mode === 'navigate' && !paginaApp) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(ris => { const c = ris.clone(); caches.open(CASSA).then(x => x.put('index.html', c)); return ris; })
      .catch(() => caches.match('index.html', { cacheName: CASSA })));
    return;
  }
  // misure delle stazioni raccolte ogni mattina (dati/ore/): sempre dalla rete, mai dalla cassa della pagina
  if (u.origin === self.location.origin && u.pathname.includes('/dati/ore/')) return;
  // file della pagina (hanno ?v= nel nome, quindi non cambiano): prima quello salvato
  const nostro = u.origin === self.location.origin || u.hostname === 'unpkg.com';
  if (!nostro) return; // dati meteo, stazioni, valanghe: ci pensa la pagina
  e.respondWith(caches.match(r).then(m => m || fetch(r).then(ris => {
    if (ris.ok && (u.hostname === 'unpkg.com' || u.search.includes('v=') || PER_STRADA.some(p => u.pathname.endsWith(p)))) {
      const c = ris.clone(); caches.open(CASSA).then(x => x.put(r, c));
    }
    return ris;
  })));
});
