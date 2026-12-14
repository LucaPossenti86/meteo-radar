// Meteo-Radar · vista RADAR: nuvole, pioggia e fulmini da ieri a domani, con Play.
// Passato (misurato):
//   - pioggia: radar della Protezione Civile (prodotto SRI, mm/h, ogni 5 minuti) se il "ponte" Cloudflare è configurato
//     (PONTE_RADAR, vedi ponte-radar/LEGGIMI.md e interfaccia/radar-dpc.js); dove il radar non arriva (Svizzera,
//     Austria, mare aperto) o se il radar manca, pioggia stimata dal satellite EUMETSAT (prodotto H SAF H40B).
//     Radar e satellite sono uniti in un'unica immagine: il satellite resta solo fuori dalla portata del radar.
//   - nuvole dal canale infrarosso e fulmini dal Lightning Imager di Meteosat Third Generation (EUMETSAT EUMETView, WMS).
// Futuro (previsto): griglia di punti Open-Meteo sull'area della mappa, scaricata solo quando serve,
//   passando dal contatore della quota del motore (MR.meteo.richiesta) e tenuta in memoria per un'ora.
// Le immagini esterne si MOSTRANO soltanto (senza leggerne i pixel), quindi non serve il permesso CORS.
(function () {
'use strict';

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/';
const EUM_WMS = 'https://view.eumetsat.int/geoserver/mtg_fd/ows';
const ORE_PASSATE = 24, ORE_FUTURE = 24, PASSO_PASSATO = 30; // minuti tra due immagini misurate
const MAX_PUNTI = 160;          // punti della griglia di previsione (circa una chiamata ciascuno)
const VALIDITA_PREV = 60 * 60e3; // la previsione scaricata vale un'ora
const VELOCITA = 650;           // ms per immagine durante il Play
const AREA_INIZIALE = [[43.4, 6.3], [47.4, 14.2]]; // Alpi italiane e Nord Italia
// Indirizzo del ponte per il radar della Protezione Civile (Cloudflare Worker). Vuoto ('') = si usa solo il satellite.
// Per provarne uno senza toccare il file: localStorage.setItem('mr-ponte-radar', 'https://…workers.dev')
const PONTE_RADAR = (function () { try { return localStorage.getItem('mr-ponte-radar') || ''; } catch (e) { return ''; } })()
  || 'https://meteo-radar-ponte.luca-possenti.workers.dev'; // account Cloudflare di Luca, creato il 7/12/2026
const VELOCITA_SCELTE = [['lenta', 1100], ['normale', 650], ['veloce', 300]];
const VUOTA = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const leggiPref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const salvaPref = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* niente */ } };

// nomi sulla foto da satellite: [nome, lat, lon, zoom minimo]
const CITTA = [
  ['Milano', 45.464, 9.19, 5], ['Torino', 45.07, 7.686, 5], ['Genova', 44.407, 8.934, 5], ['Venezia', 45.438, 12.335, 5], ['Bologna', 44.494, 11.343, 5],
  ['Firenze', 43.77, 11.256, 5], ['Roma', 41.903, 12.496, 5], ['Zurigo', 47.377, 8.54, 5], ['Monaco di B.', 48.137, 11.575, 5], ['Vienna', 48.208, 16.373, 5],
  ['Lione', 45.764, 4.835, 5], ['Marsiglia', 43.296, 5.37, 5], ['Lubiana', 46.056, 14.506, 5], ['Zagabria', 45.815, 15.982, 5], ['Napoli', 40.852, 14.268, 5],
  ['Trento', 46.067, 11.121, 6], ['Bolzano', 46.498, 11.354, 6], ['Aosta', 45.737, 7.315, 6], ['Trieste', 45.649, 13.777, 6], ['Verona', 45.438, 10.992, 6],
  ['Innsbruck', 47.269, 11.404, 6], ['Ginevra', 46.204, 6.143, 6], ['Nizza', 43.71, 7.262, 6], ['Ancona', 43.616, 13.519, 6], ['Bergamo', 45.698, 9.677, 7],
  ['Brescia', 45.541, 10.211, 7], ['Como', 45.808, 9.085, 7], ['Sondrio', 46.17, 9.87, 7], ['Domodossola', 46.116, 8.292, 7], ['Belluno', 46.14, 12.217, 7],
  ['Udine', 46.063, 13.235, 7], ['Cuneo', 44.384, 7.543, 7], ['Lugano', 46.004, 8.951, 7], ['Coira', 46.85, 9.532, 7], ['Chamonix', 45.924, 6.869, 7],
  ['Cortina', 46.537, 12.135, 8], ['Bormio', 46.467, 10.37, 8], ['Courmayeur', 45.796, 6.972, 8], ['Merano', 46.67, 11.16, 8], ['Brunico', 46.796, 11.938, 8]
];
const R = {
  mappa: null, fotogrammi: [], i: 0, play: false, timer: null,
  livelli: { pioggia: true, nuvole: true, fulmini: true, preferiti: true },
  fontePioggia: PONTE_RADAR && window.MRradarDPC ? 'radar' : 'satellite', soloSat: new Set(),
  velocita: +leggiPref('mr-radar-velocita', VELOCITA) || VELOCITA, prefStrato: null, blob: [],
  strati: new Map(),     // chiave tipo|tempo -> strato Leaflet
  prev: null,            // griglia di previsione scaricata
  prevStrati: new Map(), // indice fotogramma -> immagine della previsione
  caricando: false, errorePrev: null, ultimoRadar: null, vista: 0, falliti: new Map(),
};

// ------------------------------------------------ Leaflet, caricato solo quando si apre la vista
let leaflet = null;
function caricaLeaflet() {
  if (window.L) return Promise.resolve();
  if (leaflet) return leaflet;
  leaflet = new Promise((ok, no) => {
    const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = LEAFLET + 'leaflet.css'; document.head.appendChild(c);
    const s = document.createElement('script'); s.src = LEAFLET + 'leaflet.js'; s.onload = ok; s.onerror = () => { leaflet = null; no(new Error('Non riesco a caricare la libreria della mappa (Leaflet): controlla la connessione.')); };
    document.head.appendChild(s);
  });
  return leaflet;
}

// ------------------------------------------------ tempo
const fmtOra = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
const fmtGiorno = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', timeZone: 'Europe/Rome' });
const giornoRoma = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(t);
function etichettaGiorno(t) {
  const g = giornoRoma(t), oggi = giornoRoma(Date.now());
  const d = (Date.parse(g) - Date.parse(oggi)) / 864e5;
  return d === 0 ? 'Oggi' : d === -1 ? 'Ieri' : d === 1 ? 'Domani' : d === 2 ? 'Dopodomani' : fmtGiorno.format(t);
}
const iso = t => new Date(t).toISOString().replace('.000Z', 'Z');

function costruisciFotogrammi() {
  const passo = PASSO_PASSATO * 60e3;
  // le immagini del satellite arrivano con circa un quarto d'ora di ritardo
  const ultimo = Math.floor((Date.now() - 20 * 60e3) / passo) * passo;
  const fine = Math.floor(ultimo / passo) * passo;
  const f = [];
  for (let t = fine - ORE_PASSATE * 3600e3; t <= fine; t += passo) f.push({ t, tipo: 'mis' });
  const prossima = Math.ceil((Date.now() + 1) / 3600e3) * 3600e3;
  for (let t = prossima; t <= prossima + ORE_FUTURE * 3600e3; t += 3600e3) f.push({ t, tipo: 'prev' });
  R.fotogrammi = f;
  R.iAdesso = f.findIndex(x => x.tipo === 'prev') - 1;
  if (R.iAdesso < 0) R.iAdesso = f.length - 1;
}

// ------------------------------------------------ strati misurati
function stratoMisurato(tipo, t) {
  const k = tipo + '|' + t;
  if (R.strati.has(k)) return R.strati.get(k);
  let s;
  const strato = { pioggia: ['mrPioggia', 'mtg_fd:h40b'], nuvole: ['mrNuvole', 'mtg_fd:ir105_hrfi'], fulmini: ['mrFulmini', 'mtg_fd:li_afa'] }[tipo];
  s = L.tileLayer.wms(EUM_WMS, { pane: strato[0], layers: strato[1], format: 'image/png', transparent: true, version: '1.3.0', time: iso(t),
    opacity: 0, tileSize: 512, zoomOffset: -1, maxZoom: 12 });
  s._mrPronto = false;
  s.on('loading', () => { s._mrPronto = false; });
  s.on('load', () => { s._mrPronto = true; segnalaCarico(); });
  s.on('tileerror', () => { R.falliti.set(k, (R.falliti.get(k) || 0) + 1); });
  R.strati.set(k, s);
  return s;
}
// pioggia dal radar della Protezione Civile: il ponte consegna il GeoTIFF, radar-dpc.js lo colora in Web Mercator
let scalaRGBA = null;
function stratoRadar(t) {
  const k = 'radar|' + t;
  if (R.strati.has(k)) return R.strati.get(k);
  if (!scalaRGBA) scalaRGBA = SCALA_PIOGGIA.map(([v, c]) => { const m = c.match(/[\d.]+/g).map(Number); return [v, [m[0], m[1], m[2], Math.round(m[3] * 255)]]; });
  const A = MRradarDPC.AREA, vista = R.vista;
  const s = L.imageOverlay(VUOTA, [[A.s, A.o], [A.n, A.e]], { pane: 'mrPioggia', opacity: 0, interactive: false });
  s._mrPronto = false;
  R.strati.set(k, s);
  const radar = fetch(PONTE_RADAR.replace(/\/+$/, '') + '/sri?t=' + t)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).catch(() => null);
  Promise.all([radar, satellitePioggia(t)])
    .then(([buf, sat]) => new Promise((ok, no) => {
      let tela;
      if (buf) tela = MRradarDPC.disegna(buf, scalaRGBA, sat).tela;
      else if (sat) { // radar assente: solo satellite, su tutta l'area
        R.soloSat.add(k);
        tela = document.createElement('canvas'); tela.width = MRradarDPC.LARG; tela.height = MRradarDPC.ALT;
        tela.getContext('2d').drawImage(sat, 0, 0, tela.width, tela.height);
      } else throw new Error('nessuna immagine');
      tela.toBlob(b => (b ? ok(b) : no(new Error('immagine'))));
    }))
    .then(b => { if (vista !== R.vista) return; const u = URL.createObjectURL(b); R.blob.push(u); s.setUrl(u); s._mrPronto = true; segnalaCarico(); })
    .catch(() => { R.falliti.set(k, 99); s._mrPronto = true; segnalaCarico(); });
  return s;
}
// pioggia stimata dal satellite sulla stessa area e con gli stessi pixel dell'immagine del radar (EUMETView permette CORS)
function satellitePioggia(t) {
  const A = MRradarDPC.AREA, X = lo => lo * 20037508.342789244 / 180, Y = la => Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) * 6378137;
  const u = EUM_WMS + '?service=WMS&request=GetMap&version=1.3.0&layers=mtg_fd:h40b&styles=&format=image/png&transparent=true&crs=EPSG:3857'
    + `&bbox=${X(A.o)},${Y(A.s)},${X(A.e)},${Y(A.n)}&width=${MRradarDPC.LARG}&height=${MRradarDPC.ALT}&time=${iso(t)}`;
  return fetch(u).then(r => { if (!r.ok || !/image/.test(r.headers.get('content-type') || '')) throw new Error('satellite'); return r.blob(); })
    .then(b => createImageBitmap(b)).catch(() => null);
}
const strato = (tipo, t) => (tipo === 'pioggia' && R.fontePioggia === 'radar' ? stratoRadar(t) : stratoMisurato(tipo, t));
const chiaveStrato = (tipo, t) => (tipo === 'pioggia' && R.fontePioggia === 'radar' ? 'radar|' : tipo + '|') + t;
// il fotogramma j ha già tutte le immagini arrivate?
function pronto(j) {
  const f = R.fotogrammi[j]; if (!f || f.tipo !== 'mis') return true;
  return ['pioggia', 'nuvole', 'fulmini'].every(k => !R.livelli[k] || (R.strati.get(chiaveStrato(k, f.t)) || {})._mrPronto);
}
let segnalaTimer = 0;
function segnalaCarico() { clearTimeout(segnalaTimer); segnalaTimer = setTimeout(() => { if (R.mappa) disegnaTempo(); }, 80); }

// tiene in mappa solo il fotogramma attuale e i due successivi (precaricati, invisibili)
function aggiornaStratiMisurati() {
  const f = R.fotogrammi, i = R.i, vivi = new Set();
  for (const tipo of ['pioggia', 'nuvole', 'fulmini']) {
    if (!R.livelli[tipo]) continue;
    for (let j = i; j <= i + 2 && j < f.length; j++) {
      if (f[j].tipo !== 'mis') continue;
      const s = strato(tipo, f[j].t);
      vivi.add(s);
      if (!R.mappa.hasLayer(s)) s.addTo(R.mappa);
      s.setOpacity(j === i ? 1 : 0);
    }
  }
  R.strati.forEach(s => { if (!vivi.has(s) && R.mappa.hasLayer(s)) R.mappa.removeLayer(s); });
}

// ------------------------------------------------ previsione su griglia
function areaPrevisione() {
  const b = R.mappa.getBounds();
  let s = Math.max(35.5, b.getSouth()), n = Math.min(48.5, b.getNorth()), o = Math.max(5, b.getWest()), e = Math.min(20, b.getEast());
  if (n - s < 0.1 || e - o < 0.1) return null; // fuori dalla zona coperta
  // vista molto ravvicinata: si scarica almeno un quadrato di circa 0,6° attorno al centro
  if (n - s < 0.6) { const c = (n + s) / 2; s = c - 0.3; n = c + 0.3; }
  if (e - o < 0.8) { const c = (e + o) / 2; o = c - 0.4; e = c + 0.4; }
  const k = Math.cos((s + n) / 2 * Math.PI / 180);
  let passo = Math.sqrt((n - s) * (e - o) * k / MAX_PUNTI);
  passo = Math.max(0.05, Math.ceil(passo * 20) / 20);
  const dLo = +(passo / k).toFixed(3);
  s = Math.floor(s / passo) * passo; o = Math.floor(o / dLo) * dLo;
  const righe = Math.max(2, Math.ceil((n - s) / passo) + 1), col = Math.max(2, Math.ceil((e - o) / dLo) + 1);
  return { s: +s.toFixed(3), o: +o.toFixed(3), passo, dLo, righe, col, n: righe * col };
}
const chiavePrev = a => 'radar-prev:' + [a.s, a.o, a.passo, a.dLo, a.righe, a.col].join(',');

async function caricaPrevisione(forza) {
  if (R.caricando) return;
  const a = areaPrevisione();
  if (!a) { R.errorePrev = 'Area fuori dalla zona coperta (Italia e Alpi).'; disegnaStato(); return; }
  const chiave = chiavePrev(a), vista = R.vista;
  R.caricando = true; R.errorePrev = null; disegnaStato();
  try {
    let dati = forza ? null : await MR.meteo.leggiMemoria(chiave);
    if (!dati || Date.now() - dati.ora > VALIDITA_PREV) {
      const punti = [];
      for (let r = 0; r < a.righe; r++) for (let c = 0; c < a.col; c++) punti.push([+(a.s + r * a.passo).toFixed(3), +(a.o + c * a.dLo).toFixed(3)]);
      const valori = [];
      for (let k = 0; k < punti.length; k += 80) {
        const gruppo = punti.slice(k, k + 80);
        const j = await MR.meteo.richiesta(MR.meteo.URL_PREVISIONI, {
          latitude: gruppo.map(p => p[0]).join(','), longitude: gruppo.map(p => p[1]).join(','),
          hourly: 'precipitation,cloud_cover,weather_code', forecast_hours: ORE_FUTURE + 2, timezone: 'GMT', timeformat: 'unixtime',
        }, gruppo.length);
        (Array.isArray(j) ? j : [j]).forEach(x => valori.push(x.hourly));
        if (typeof window.disegnaQuotaMR === 'function') window.disegnaQuotaMR();
      }
      dati = { ora: Date.now(), area: a, tempi: valori[0].time.map(x => x * 1000), valori: valori.map(h => ({ p: h.precipitation, c: h.cloud_cover, w: h.weather_code })) };
      MR.meteo.scriviMemoria(chiave, dati);
    }
    if (vista !== R.vista) return;
    R.prev = dati; R.prevStrati.forEach(s => R.mappa.removeLayer(s)); R.prevStrati.clear();
  } catch (e) {
    R.errorePrev = (e && e.message) || String(e);
  } finally {
    R.caricando = false;
    if (vista === R.vista) { disegnaStato(); mostra(); }
  }
}

// colori della previsione: una sola tinta per intensità (blu), grigio per le nuvole, triangoli per i temporali
// stessa scala della pioggia stimata dal satellite (legenda H SAF di EUMETSAT), così passato e futuro si confrontano
const SCALA_PIOGGIA = [[0.1, 'rgba(200,240,192,.85)'], [2, 'rgba(157,224,154,.9)'], [4, 'rgba(102,200,102,.9)'], [7, 'rgba(51,176,51,.92)'], [10, 'rgba(51,153,204,.92)'],
  [15, 'rgba(51,102,255,.92)'], [20, 'rgba(0,0,255,.92)'], [25, 'rgba(102,0,204,.92)'], [30, 'rgba(153,51,204,.92)'], [40, 'rgba(204,0,153,.92)'], [50, 'rgba(128,0,128,.92)']];
function coloreP(v) { let c = null; for (const [s, k] of SCALA_PIOGGIA) if (v >= s) c = k; return c; }
function immaginePrevisione(i) {
  if (R.prevStrati.has(i)) return R.prevStrati.get(i);
  const d = R.prev, t = R.fotogrammi[i].t, h = d.tempi.indexOf(t);
  if (h < 0) return null;
  const a = d.area, cell = 24, W = a.col * cell, H = a.righe * cell;
  // campo continuo: un pixel per punto, poi ingrandito con sfumatura (nuvole e pioggia)
  const piccolo = document.createElement('canvas'); piccolo.width = a.col; piccolo.height = a.righe;
  const g = piccolo.getContext('2d'), img = g.createImageData(a.col, a.righe);
  const grande = document.createElement('canvas'); grande.width = W; grande.height = H;
  const G = grande.getContext('2d');
  const strato = (fn) => {
    for (let r = 0; r < a.righe; r++) for (let c = 0; c < a.col; c++) {
      const v = d.valori[r * a.col + c], o = ((a.righe - 1 - r) * a.col + c) * 4, col = v ? fn(v, h) : null;
      const m = col ? col.match(/[\d.]+/g).map(Number) : [0, 0, 0, 0];
      img.data[o] = m[0]; img.data[o + 1] = m[1]; img.data[o + 2] = m[2]; img.data[o + 3] = Math.round((m[3] == null ? 1 : m[3]) * 255);
    }
    g.putImageData(img, 0, 0); G.imageSmoothingEnabled = true; G.drawImage(piccolo, 0, 0, W, H);
  };
  if (R.livelli.nuvole) strato((v, h) => { const x = v.c[h]; return x >= 20 ? 'rgba(90,100,108,' + (x / 100 * 0.5).toFixed(2) + ')' : null; });
  if (R.livelli.pioggia) strato((v, h) => coloreP(v.p[h]));
  if (R.livelli.fulmini) {
    G.lineWidth = 2; G.strokeStyle = '#8a3b00'; G.fillStyle = 'rgba(240,140,40,.85)';
    for (let r = 0; r < a.righe; r++) for (let c = 0; c < a.col; c++) {
      const v = d.valori[r * a.col + c]; if (!v || !(v.w[h] >= 95)) continue;
      const x = (c + 0.5) * cell, y = (a.righe - 1 - r + 0.5) * cell;
      G.beginPath(); G.moveTo(x, y - 8); G.lineTo(x + 8, y + 6); G.lineTo(x - 8, y + 6); G.closePath(); G.fill(); G.stroke();
    }
  }
  const b = [[a.s - a.passo / 2, a.o - a.dLo / 2], [a.s + (a.righe - 0.5) * a.passo, a.o + (a.col - 0.5) * a.dLo]];
  const s = L.imageOverlay(grande.toDataURL(), b, { pane: 'mrPrev', opacity: 1, interactive: false });
  R.prevStrati.set(i, s);
  return s;
}

// ------------------------------------------------ disegno del fotogramma attuale
function mostra() {
  if (!R.mappa) return;
  const f = R.fotogrammi[R.i];
  aggiornaStratiMisurati();
  R.prevStrati.forEach((s, j) => { if (j !== R.i && R.mappa.hasLayer(s)) R.mappa.removeLayer(s); });
  if (f.tipo === 'prev') {
    if (!R.prev && !R.caricando && !R.errorePrev) caricaPrevisione();
    if (R.prev) { const s = immaginePrevisione(R.i); if (s && !R.mappa.hasLayer(s)) s.addTo(R.mappa); }
  }
  disegnaTempo();
}
function disegnaTempo() {
  const f = R.fotogrammi[R.i], el = $('#rOra'); if (!el) return;
  const prev = f.tipo === 'prev';
  el.innerHTML = `<span class="rg">${etichettaGiorno(f.t)}</span> <b class="num">${fmtOra.format(f.t)}</b>`;
  const tp = $('#rTipo');
  tp.className = 'rtipo ' + (prev ? 'prev' : 'mis');
  const carica = !prev && !pronto(R.i);
  tp.innerHTML = (carica ? '<span class="spin" aria-hidden="true"></span>' : '') + (prev ? 'previsto' : (R.i === R.iAdesso ? 'misurato · ultimo' : 'misurato')) + (carica ? ' · carico…' : '');
  const sl = $('#rSlider'); sl.value = R.i; sl.setAttribute('aria-valuetext', etichettaGiorno(f.t) + ' ' + fmtOra.format(f.t) + ', ' + tp.textContent);
  const kp = chiaveStrato('pioggia', f.t), fall = R.livelli.pioggia && !prev && R.strati.has(kp) && (R.falliti.get(kp) || 0) > 3;
  $('#rNota').textContent = prev && R.caricando ? 'Scarico la previsione per quest\'area…' : prev && R.errorePrev ? 'Previsione non arrivata: ' + R.errorePrev
    : fall ? (R.fontePioggia === 'radar' ? 'Radar e satellite non disponibili per quest\'ora.' : 'Immagini del satellite non disponibili per quest\'ora.')
    : R.livelli.pioggia && !prev && R.soloSat.has(kp) ? 'Radar non disponibile per quest\'ora: pioggia stimata dal satellite.' : '';
  // segni sulla scala del tempo: immagini già arrivate
  const segni = $('#rCarichi');
  if (segni) segni.innerHTML = R.fotogrammi.map((x, j) => x.tipo === 'mis' && toccato(j) && pronto(j) ? `<i style="left:${(j / (R.fotogrammi.length - 1) * 100).toFixed(2)}%"></i>` : '').join('');
}
// un fotogramma è "toccato" se almeno una sua immagine è stata chiesta
function toccato(j) { const t = R.fotogrammi[j].t; return ['pioggia', 'nuvole', 'fulmini'].some(k => R.livelli[k] && R.strati.has(chiaveStrato(k, t))); }
const gradi = x => String(x).replace('.', ',') + '°';
// la previsione scaricata basta per quello che si vede, o conviene riscaricarla più fitta / per un'altra zona?
function serveDettaglio() {
  const d = R.prev, a = areaPrevisione(); if (!d || !a) return null;
  const p = d.area, b = R.mappa.getBounds();
  const copre = b.getSouth() >= p.s - p.passo && b.getNorth() <= p.s + p.righe * p.passo && b.getWest() >= p.o - p.dLo && b.getEast() <= p.o + p.col * p.dLo;
  if (!copre) return { a, testo: `previsione per quest'area (${a.n} chiamate)` };
  if (a.passo <= p.passo * 0.6) return { a, testo: `più dettaglio: un punto ogni ${gradi(a.passo)} (${a.n} chiamate)` };
  return null;
}
function disegnaStato() {
  const b = $('#rPrevStato'); if (!b) return;
  const d = R.prev, piu = d && !R.caricando ? serveDettaglio() : null;
  b.innerHTML = R.caricando ? '<span class="spin"></span> previsione in arrivo…'
    : d ? `previsione Open-Meteo delle ${fmtOra.format(d.ora)} · ${d.area.n} punti, uno ogni ${gradi(d.area.passo)}`
      + (piu ? ` · <button class="lnk forte" id="rRiprev" type="button">${piu.testo}</button>` : ` <button class="lnk" id="rRiprev" type="button">aggiorna</button>`)
    : R.errorePrev ? `previsione non arrivata · <button class="lnk" id="rRiprev" type="button">riprova</button>`
    : `previsione: si scarica quando passi oltre "adesso" (circa ${areaPrevisione() ? areaPrevisione().n : '–'} chiamate, vale un'ora)`;
  const rp = $('#rRiprev'); if (rp) rp.onclick = () => caricaPrevisione(true);
}

// ------------------------------------------------ Play
function vai(i) { R.i = Math.max(0, Math.min(R.fotogrammi.length - 1, i)); mostra(); }
// durante il Play l'ora non si annuncia a ogni immagine (troppi messaggi per il lettore di schermo): si riaccende in pausa (revisione 8/12/2026)
const annuncioOra = on => { const el = document.querySelector('.rora'); if (el) el.setAttribute('aria-live', on ? 'polite' : 'off'); };
function ferma() { R.play = false; clearTimeout(R.timer); annuncioOra(true); const b = $('#rPlay'); if (b) { b.innerHTML = '<span aria-hidden="true">▶</span> Play'; b.title = 'Avvia l\'animazione'; } }
function avvia() {
  R.play = true; annuncioOra(false); const b = $('#rPlay'); b.innerHTML = '<span aria-hidden="true">❚❚</span> Pausa'; b.title = 'Ferma l\'animazione';
  if (R.i >= R.fotogrammi.length - 1) vai(0);
  const passo = () => {
    if (!R.play || !R.mappa) return;
    const prossimo = R.i + 1;
    if (prossimo >= R.fotogrammi.length) { ferma(); return; }
    vai(prossimo);
    // aspetta che le immagini del prossimo fotogramma siano arrivate (al massimo 3 secondi)
    const t0 = Date.now(), prossimoPronto = () => {
      return pronto(R.i + 1);
    };
    const attendi = () => { if (!R.play) return; if (prossimoPronto() || Date.now() - t0 > 3000) R.timer = setTimeout(passo, R.velocita); else R.timer = setTimeout(attendi, 120); };
    attendi();
  };
  R.timer = setTimeout(passo, 200);
}

// ------------------------------------------------ vista
function scalaTempo() {
  // barra del tempo ridisegnata (8/12/2026): passato pieno, futuro a righe, tacche dei giorni e delle ore 6, 12, 18
  const f = R.fotogrammi, n = f.length - 1, pos = i => (i / n * 100).toFixed(2);
  const segni = [];
  let prima = null;
  f.forEach((x, i) => {
    const g = giornoRoma(x.t), hm = fmtOra.format(x.t);
    if (g !== prima) { if (prima !== null) segni.push(`<span class="rgiorno" style="left:${pos(i)}%">${etichettaGiorno(x.t)}</span>`); else segni.push(`<span class="rgiorno primo" style="left:0">${etichettaGiorno(x.t)}</span>`); prima = g; }
    else if (/^(06|12|18):00$/.test(hm)) segni.push(`<span class="rh" style="left:${pos(i)}%">${hm.slice(0, 2)}</span>`);
  });
  const pa = R.iAdesso / n * 100;
  return `<div class="rscala" aria-hidden="true"><i class="rpass" style="width:${pa.toFixed(2)}%"></i><i class="rfut" style="left:${pa.toFixed(2)}%"></i>
    <span class="radesso" style="left:${pa.toFixed(2)}%">adesso</span>${segni.join('')}</div>`;
}
const CHIP = [['pioggia', 'Pioggia'], ['nuvole', 'Nuvole'], ['fulmini', 'Fulmini<span class="solo-pc"> e temporali</span>'], ['preferiti', 'Preferiti']];

// ------------------------------------------------ preferiti sulla mappa
function luoghiPreferiti() {
  try { return (window.MR && MR.preferiti ? MR.preferiti.tutti() : []).filter(p => p.luogo && typeof p.luogo.la === 'number' && typeof p.luogo.lo === 'number'); }
  catch (e) { return []; }
}
const STELLA = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.4l-5.8 3 1.1-6.4-4.7-4.6 6.5-.9z" fill="#fff" stroke="#1d5d78" stroke-width="2" stroke-linejoin="round"/></svg>';
function disegnaPreferiti() {
  if (R.prefStrato) { R.mappa.removeLayer(R.prefStrato); R.prefStrato = null; }
  if (!R.livelli.preferiti) return;
  const g = R.prefStrato = L.layerGroup();
  luoghiPreferiti().forEach(p => {
    const l = p.luogo, link = typeof window.linkSchedaMR === 'function' ? window.linkSchedaMR(l) : null;
    const m = L.marker([l.la, l.lo], { pane: 'mrPref', icon: L.divIcon({ className: 'rpref', html: STELLA, iconSize: [18, 18], iconAnchor: [9, 9] }), title: p.nome, keyboard: true });
    m.bindTooltip(esc(p.nome), { direction: 'right', offset: [8, 0], className: 'rpref-et', permanent: R.mappa.getZoom() >= 7 });
    m.bindPopup(`<b>${esc(p.nome)}</b>${typeof l.q === 'number' ? `<br><span class="num">${l.q} m</span>` : ''}${link ? `<br><a href="${esc(link)}">Apri la scheda</a>` : ''}`);
    g.addLayer(m);
  });
  g.addTo(R.mappa);
}
function centra(v) {
  if (v === '') { R.mappa.flyToBounds(AREA_INIZIALE, { duration: 0.6 }); return; }
  const p = luoghiPreferiti()[+v]; if (!p) return;
  R.mappa.flyTo([p.luogo.la, p.luogo.lo], 9, { duration: 0.8 });
}

// ------------------------------------------------ legenda e fonti (cambiano con la fonte della pioggia)
function testoLegendaPassato() {
  const radar = R.fontePioggia === 'radar';
  return `<b>Prima di "adesso": misurato</b>
    <ul><li>${radar ? 'pioggia dal radar della Protezione Civile (preciso); dove il radar non arriva (Svizzera e Austria interne, mare aperto) è stimata dal satellite, meno preciso'
      : 'pioggia stimata dal satellite (meno precisa di un radar, ma copre tutte le Alpi)'}</li>
    <li><i class="sw" style="background:linear-gradient(90deg,#55606a,#f4f7f9)"></i>nuvole dal satellite (più bianco = nube più alta e fredda)</li>
    <li><i class="sw" style="background:linear-gradient(90deg,#ffe98a,#f39a2b,#c4161c)"></i>fulmini dal satellite</li></ul>`;
}
function testoFonti() {
  const anno = new Date().getFullYear();
  return 'Fonti: ' + (R.fontePioggia === 'radar' ? 'pioggia misurata: radar © Dipartimento della Protezione Civile (CC BY 4.0) · pioggia fuori portata del radar, nuvole e fulmini: ' : 'pioggia, nuvole e fulmini misurati: ')
    + `contiene dati EUMETSAT Meteosat ${anno} (EUMETView: H SAF H40B, MTG FCI, Lightning Imager; CC BY 4.0) · previsione Open-Meteo.com (CC BY 4.0) · sfondo: Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016), CC BY 4.0.`;
}
function disegnaLegenda() {
  const a = $('#rLegPass'); if (a) a.innerHTML = testoLegendaPassato();
  const f = $('#rFonti'); if (f) f.textContent = testoFonti();
}

async function apri(contenitore) {
  const vista = ++R.vista;
  ferma();
  contenitore.innerHTML = `<div class="sech" style="margin-bottom:6px"><div><p class="cap solo-pc" style="margin:0 0 4px">Italia e Alpi · da ieri a domani</p><h1>Radar e previsione</h1></div></div>
  <div class="loadline"><span class="spin"></span>Preparo la mappa…</div>`;
  try {
    await caricaLeaflet();
  } catch (e) {
    if (vista !== R.vista) return;
    contenitore.innerHTML = `<div class="err" role="alert"><h2>Mappa non disponibile</h2><p>${esc(e.message)}</p><button class="btn pri" onclick="location.reload()">Riprova</button></div>`; return;
  }
  if (vista !== R.vista) return;
  costruisciFotogrammi();
  R.i = R.iAdesso; R.strati.clear(); R.prevStrati.clear(); R.falliti.clear();
  if (R.prev && Date.now() - R.prev.ora > VALIDITA_PREV) R.prev = null;
  R.errorePrev = null;
  const pref = luoghiPreferiti();
  contenitore.innerHTML = `<div class="sech" style="margin-bottom:6px"><div><p class="cap solo-pc" style="margin:0 0 4px">Italia e Alpi · da ieri a domani</p><h1>Radar e previsione</h1></div></div>
  <div class="rbarrasu"><div class="rlivelli" role="group" aria-label="Cosa mostrare">${CHIP.filter(([k]) => k !== 'preferiti' || pref.length).map(([k, t]) => `<button class="mchip" data-rl="${k}" aria-pressed="${R.livelli[k]}">${t}</button>`).join('')}</div>
   ${pref.length ? `<label class="rsel rvai"><span class="solo-pc">Vai a</span> <select id="rCentra" aria-label="Vai a"><option value="">Italia e Alpi</option>${pref.map((p, j) => `<option value="${j}">${esc(p.nome)}</option>`).join('')}</select></label>` : ''}</div>
  <div class="rmapw"><div id="rMappa" class="rmappa" role="region" aria-label="Mappa animata di pioggia, nuvole e fulmini"></div>
   <div class="rora" aria-live="polite"><div id="rOra"></div><span id="rTipo" class="rtipo"></span></div>
   <p class="rnota" id="rNota" role="status"></p></div>
  <div class="rplayer">
   <div class="rctl"><button class="btn" id="rIndietro" aria-label="Un passo indietro" title="Un passo indietro">‹</button><button class="btn pri" id="rPlay" title="Avvia l'animazione"><span aria-hidden="true">▶</span> Play</button><button class="btn" id="rAvanti" aria-label="Un passo avanti" title="Un passo avanti">›</button></div>
   <div class="rslw"><input type="range" id="rSlider" min="0" max="${R.fotogrammi.length - 1}" step="1" value="${R.i}" aria-label="Ora mostrata">${scalaTempo()}<div class="rcarichi" id="rCarichi" aria-hidden="true"></div></div>
   <div class="rctl2"><button class="btn" id="rAdesso">Adesso</button><label class="rsel"><span class="hide-s">Velocità</span> <select id="rVel" aria-label="Velocità">${VELOCITA_SCELTE.map(([t, v]) => `<option value="${v}"${v === R.velocita ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
  </div>
  <details class="rlegd"><summary>Legenda e fonti</summary>
  <div class="rleg">
   <div class="rscalap"><b>Pioggia, mm/h</b> <span class="cap">(stessa scala per misurato e previsto)</span>
    <div class="rbarra">${SCALA_PIOGGIA.map(([s, c]) => `<span><i style="background:${c}"></i>${String(s).replace('.', ',')}</span>`).join('')}</div></div>
   <div id="rLegPass"></div>
   <div><b>Dopo "adesso": previsto</b>
    <ul><li><i class="sw" style="background:rgba(90,100,108,.45)"></i>nuvolosità prevista</li>
    <li><span class="tri" aria-hidden="true">▲</span>△ temporale previsto (i fulmini futuri non si possono prevedere: si segna dove i modelli danno temporali)</li></ul>
    <p class="cap" id="rPrevStato"></p></div>
  </div>
  <p class="cap" id="rFonti" style="margin-top:12px"></p></details>`;
  const m = R.mappa = L.map('rMappa', { zoomControl: false, attributionControl: true, minZoom: 5, maxZoom: 11, maxBounds: [[33, -2], [52, 26]] });
  m.attributionControl.setPrefix(false);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Avvicina', zoomOutTitle: 'Allontana' }).addTo(m);
  [['mrNuvole', 410], ['mrPioggia', 420], ['mrPrev', 430], ['mrFulmini', 440], ['mrPref', 620]].forEach(([n, z]) => { m.createPane(n).style.zIndex = z; });
  // sfondo OpenStreetMap a colori reali (8/12/2026); sopra pioggia, nuvole e fulmini
  // sfondo: foto da satellite senza nuvole (Sentinel-2 cloudless, 9/12/2026), così le nuvole bianche risaltano;
  // con ?base=osm si torna alla mappa OpenStreetMap. Sopra: nomi delle città, pioggia, nuvole e fulmini
  const base = new URLSearchParams(location.search).get('base') === 'osm' ? 'osm' : 'foto';
  m.getContainer().classList.add('base-' + base);
  const att = ' · radar DPC · EUMETSAT · Open-Meteo';
  if (base === 'foto') {
    L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
      { attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">© EOX</a>' + att, maxZoom: 12, className: 'rbase' }).addTo(m);
    m.createPane('mrNomi').style.zIndex = 600;
    const nomi = L.layerGroup().addTo(m);
    const aggiornaNomi = () => { nomi.clearLayers(); const z = m.getZoom();
      CITTA.forEach(([n, la, lo, zmin]) => { if (z >= zmin) nomi.addLayer(L.marker([la, lo], { pane: 'mrNomi', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'rcitta', html: `<i></i><span>${n}</span>`, iconSize: null }) })); }); };
    m.on('zoomend', aggiornaNomi); aggiornaNomi();
  } else {
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' + att, maxZoom: 12, className: 'rbase' }).addTo(m);
  }
  contenitore.classList.add('vradar');
  adattaAltezza();
  m.fitBounds(AREA_INIZIALE);
  collega();
  disegnaLegenda();
  disegnaStato();
  disegnaPreferiti();
  mostra();
  let zoomPrima = m.getZoom();
  m.on('moveend', () => { if (vista !== R.vista) return; disegnaStato(); });
  m.on('zoomend', () => { const z = m.getZoom(); if ((z >= 7) !== (zoomPrima >= 7)) disegnaPreferiti(); zoomPrima = z; });
}
// tutta la pagina in una schermata (8/12/2026): la mappa prende l'altezza che resta dopo titolo, comandi e legenda chiusa
function adattaAltezza() {
  const mp = $('#rMappa'), main = $('#view'); if (!mp || !main) return;
  const tab = $('#tab'), barra = tab && getComputedStyle(tab).display !== 'none' ? tab.offsetHeight : 0;
  const ultimo = [...main.children].reverse().find(x => x.getClientRects().length), sotto = ultimo ? ultimo.getBoundingClientRect().bottom + parseFloat(getComputedStyle(ultimo).marginBottom || 0) : 0;
  const contenuto = sotto - main.getBoundingClientRect().top + parseFloat(getComputedStyle(main).paddingBottom || 0);
  const altro = contenuto - mp.offsetHeight + barra;
  const h = Math.max(260, Math.round(window.innerHeight - altro));
  if (Math.abs(h - mp.offsetHeight) > 2) { mp.style.height = h + 'px'; if (R.mappa) R.mappa.invalidateSize(); }
}
let attesaAltezza = null;
window.addEventListener('resize', () => { clearTimeout(attesaAltezza); attesaAltezza = setTimeout(() => { if (R.mappa) adattaAltezza(); }, 120); });
function collega() {
  $('#rPlay').onclick = () => (R.play ? ferma() : avvia());
  $('#rIndietro').onclick = () => { ferma(); vai(R.i - 1); };
  $('#rAvanti').onclick = () => { ferma(); vai(R.i + 1); };
  $('#rAdesso').onclick = () => { ferma(); vai(R.iAdesso); };
  $('#rSlider').oninput = e => { ferma(); vai(+e.target.value); };
  $('#rVel').onchange = e => { R.velocita = +e.target.value; salvaPref('mr-radar-velocita', R.velocita); };
  const c = $('#rCentra'); if (c) c.onchange = e => centra(e.target.value);
  document.querySelectorAll('[data-rl]').forEach(b => b.onclick = () => {
    const k = b.dataset.rl; R.livelli[k] = !R.livelli[k]; b.setAttribute('aria-pressed', R.livelli[k]);
    if (k === 'preferiti') { disegnaPreferiti(); return; }
    R.prevStrati.forEach(s => R.mappa.removeLayer(s)); R.prevStrati.clear();
    mostra();
  });
  document.onkeydown = e => {
    if (!R.mappa || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.id !== 'rSlider') return;
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); R.play ? ferma() : avvia(); }
  };
}
function chiudi() {
  R.vista++; ferma();
  const v = $('#view'); if (v) v.classList.remove('vradar');
  if (R.mappa) { R.mappa.remove(); R.mappa = null; }
  R.strati.clear(); R.prevStrati.clear(); R.prefStrato = null;
  R.blob.forEach(u => URL.revokeObjectURL(u)); R.blob = [];
}

window.MRradar = { apri, chiudi };
})();
