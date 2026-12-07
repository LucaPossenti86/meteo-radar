// Meteo-Radar · vista RADAR: nuvole, pioggia e fulmini da ieri a domani, con Play.
// Passato (misurato): da EUMETSAT (servizio EUMETView, WMS con l'ora): pioggia stimata dal satellite
//   (prodotto H SAF H40B), nuvole dal canale infrarosso e fulmini dal Lightning Imager di Meteosat Third Generation.
//   Nota 7/12/2026: il radar della Protezione Civile ha lo storico ma le sue tessere arrivano quasi incolori
//   (i colori li mette la loro app leggendo i valori, cosa che dal nostro sito il browser non permette): per ora non si usa.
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

const R = {
  mappa: null, fotogrammi: [], i: 0, play: false, timer: null,
  livelli: { pioggia: true, nuvole: true, fulmini: true },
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
  s.on('load', () => { s._mrPronto = true; });
  s.on('tileerror', () => { R.falliti.set(k, (R.falliti.get(k) || 0) + 1); });
  R.strati.set(k, s);
  return s;
}
// tiene in mappa solo il fotogramma attuale e i due successivi (precaricati, invisibili)
function aggiornaStratiMisurati() {
  const f = R.fotogrammi, i = R.i, vivi = new Set();
  for (const tipo of ['pioggia', 'nuvole', 'fulmini']) {
    if (!R.livelli[tipo]) continue;
    for (let j = i; j <= i + 2 && j < f.length; j++) {
      if (f[j].tipo !== 'mis') continue;
      const s = stratoMisurato(tipo, f[j].t);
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
  if (n - s < 0.5 || e - o < 0.5) return null;
  const k = Math.cos((s + n) / 2 * Math.PI / 180);
  let passo = Math.sqrt((n - s) * (e - o) * k / MAX_PUNTI);
  passo = Math.max(0.1, Math.ceil(passo * 20) / 20);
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
  tp.textContent = prev ? 'previsto' : (R.i === R.iAdesso ? 'misurato · ultimo' : 'misurato');
  const sl = $('#rSlider'); sl.value = R.i; sl.setAttribute('aria-valuetext', etichettaGiorno(f.t) + ' ' + fmtOra.format(f.t) + ', ' + tp.textContent);
  const k = R.strati.get('pioggia|' + f.t), fall = R.livelli.pioggia && !prev && k && (R.falliti.get('pioggia|' + f.t) || 0) > 3;
  $('#rNota').textContent = prev && R.caricando ? 'Scarico la previsione per quest\'area…' : prev && R.errorePrev ? 'Previsione non arrivata: ' + R.errorePrev
    : fall ? 'Immagini del satellite non disponibili per quest\'ora.' : '';
}
function disegnaStato() {
  const b = $('#rPrevStato'); if (!b) return;
  const d = R.prev;
  b.innerHTML = R.caricando ? '<span class="spin"></span> previsione in arrivo…'
    : d ? `previsione Open-Meteo delle ${fmtOra.format(d.ora)} · ${d.area.n} punti ogni ${String(d.area.passo).replace('.', ',')}° <button class="lnk" id="rRiprev" type="button">aggiorna per quest'area</button>`
    : R.errorePrev ? `previsione non arrivata · <button class="lnk" id="rRiprev" type="button">riprova</button>`
    : `previsione: si scarica quando passi oltre "adesso" (circa ${areaPrevisione() ? areaPrevisione().n : '–'} chiamate, vale un'ora)`;
  const rp = $('#rRiprev'); if (rp) rp.onclick = () => caricaPrevisione(true);
}

// ------------------------------------------------ Play
function vai(i) { R.i = Math.max(0, Math.min(R.fotogrammi.length - 1, i)); mostra(); }
function ferma() { R.play = false; clearTimeout(R.timer); const b = $('#rPlay'); if (b) { b.innerHTML = '▶ Play'; b.setAttribute('aria-label', 'Avvia l\'animazione'); } }
function avvia() {
  R.play = true; const b = $('#rPlay'); b.innerHTML = '❚❚ Pausa'; b.setAttribute('aria-label', 'Ferma l\'animazione');
  if (R.i >= R.fotogrammi.length - 1) vai(0);
  const passo = () => {
    if (!R.play || !R.mappa) return;
    const prossimo = R.i + 1;
    if (prossimo >= R.fotogrammi.length) { ferma(); return; }
    vai(prossimo);
    // aspetta che le immagini del prossimo fotogramma siano arrivate (al massimo 3 secondi)
    const t0 = Date.now(), pronto = () => {
      const f = R.fotogrammi[R.i + 1]; if (!f || f.tipo !== 'mis') return true;
      return ['pioggia', 'nuvole', 'fulmini'].every(k => !R.livelli[k] || (R.strati.get(k + '|' + f.t) || {})._mrPronto);
    };
    const attendi = () => { if (!R.play) return; if (pronto() || Date.now() - t0 > 3000) R.timer = setTimeout(passo, VELOCITA); else R.timer = setTimeout(attendi, 120); };
    attendi();
  };
  R.timer = setTimeout(passo, 200);
}

// ------------------------------------------------ vista
function scalaTempo() {
  const f = R.fotogrammi, n = f.length - 1;
  const segni = [];
  let prima = null;
  f.forEach((x, i) => { const g = giornoRoma(x.t); if (g !== prima) { segni.push(`<span class="rgiorno" style="left:${(i / n * 100).toFixed(2)}%">${etichettaGiorno(x.t)}</span>`); prima = g; } });
  const pa = R.iAdesso / n * 100;
  return `<div class="rscala" aria-hidden="true"><i class="rpass" style="width:${pa.toFixed(2)}%"></i><i class="rfut" style="left:${pa.toFixed(2)}%"></i>
    <span class="radesso" style="left:${pa.toFixed(2)}%">adesso</span>${segni.join('')}</div>`;
}
const CHIP = [['pioggia', 'Pioggia'], ['nuvole', 'Nuvole'], ['fulmini', 'Fulmini e temporali']];

async function apri(contenitore) {
  const vista = ++R.vista;
  ferma();
  contenitore.innerHTML = `<div class="sech" style="margin-bottom:6px"><div><p class="cap" style="margin:0 0 4px">Italia e Alpi · da ieri a domani</p><h1>Radar e previsione</h1></div></div>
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
  contenitore.innerHTML = `<div class="sech" style="margin-bottom:6px"><div><p class="cap" style="margin:0 0 4px">Italia e Alpi · da ieri a domani</p><h1>Radar e previsione</h1></div></div>
  <div class="rlivelli" role="group" aria-label="Cosa mostrare">${CHIP.map(([k, t]) => `<button class="mchip" data-rl="${k}" aria-pressed="${R.livelli[k]}">${t}</button>`).join('')}</div>
  <div class="rmapw"><div id="rMappa" class="rmappa" role="region" aria-label="Mappa animata di pioggia, nuvole e fulmini"></div>
   <div class="rora" aria-live="polite"><div id="rOra"></div><span id="rTipo" class="rtipo"></span></div></div>
  <div class="rtl">
   <div class="rctl"><button class="btn" id="rIndietro" aria-label="Un passo indietro">‹</button><button class="btn pri" id="rPlay" aria-label="Avvia l'animazione">▶ Play</button><button class="btn" id="rAvanti" aria-label="Un passo avanti">›</button><button class="btn" id="rAdesso">Adesso</button><span class="cap" id="rNota" role="status"></span></div>
   <div class="rslw"><input type="range" id="rSlider" min="0" max="${R.fotogrammi.length - 1}" step="1" value="${R.i}" aria-label="Ora mostrata">${scalaTempo()}</div>
  </div>
  <div class="rleg">
   <div class="rscalap"><b>Pioggia, mm/h</b> <span class="cap">(stessa scala per misurato e previsto)</span>
    <div class="rbarra">${SCALA_PIOGGIA.map(([s, c]) => `<span><i style="background:${c}"></i>${String(s).replace('.', ',')}</span>`).join('')}</div></div>
   <div><b>Prima di "adesso": misurato dal satellite</b>
    <ul><li>pioggia stimata dal satellite (meno precisa di un radar, ma copre tutte le Alpi)</li>
    <li><i class="sw" style="background:#7d868c"></i>nuvole (più scuro = nube più alta e fredda)</li>
    <li><i class="sw" style="background:linear-gradient(90deg,#ffe98a,#f39a2b,#c4161c)"></i>fulmini</li></ul></div>
   <div><b>Dopo "adesso": previsto</b>
    <ul><li><i class="sw" style="background:rgba(90,100,108,.45)"></i>nuvolosità prevista</li>
    <li><span class="tri" aria-hidden="true">▲</span>△ temporale previsto (i fulmini futuri non si possono prevedere: si segna dove i modelli danno temporali)</li></ul>
    <p class="cap" id="rPrevStato"></p></div>
  </div>
  <p class="cap" style="margin-top:14px">Fonti: pioggia, nuvole e fulmini misurati: contiene dati EUMETSAT Meteosat ${new Date().getFullYear()} (EUMETView: H SAF H40B, MTG FCI, Lightning Imager; CC BY 4.0) ·
   previsione Open-Meteo.com (CC BY 4.0) · mappa © OpenStreetMap.</p>`;
  const m = R.mappa = L.map('rMappa', { zoomControl: false, attributionControl: true, minZoom: 5, maxZoom: 11, maxBounds: [[33, -2], [52, 26]] });
  m.attributionControl.setPrefix(false);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Avvicina', zoomOutTitle: 'Allontana' }).addTo(m);
  [['mrNuvole', 410], ['mrPioggia', 420], ['mrPrev', 430], ['mrFulmini', 440]].forEach(([n, z]) => { m.createPane(n).style.zIndex = z; });
  // sfondo OpenStreetMap reso grigio e chiaro (CSS), così pioggia, nuvole e fulmini si leggono sopra
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 12, className: 'rbase' }).addTo(m);
  m.fitBounds(AREA_INIZIALE);
  collega();
  disegnaStato();
  mostra();
  m.on('moveend', () => { if (vista === R.vista) disegnaStato(); });
}
function collega() {
  $('#rPlay').onclick = () => (R.play ? ferma() : avvia());
  $('#rIndietro').onclick = () => { ferma(); vai(R.i - 1); };
  $('#rAvanti').onclick = () => { ferma(); vai(R.i + 1); };
  $('#rAdesso').onclick = () => { ferma(); vai(R.iAdesso); };
  $('#rSlider').oninput = e => { ferma(); vai(+e.target.value); };
  document.querySelectorAll('[data-rl]').forEach(b => b.onclick = () => {
    const k = b.dataset.rl; R.livelli[k] = !R.livelli[k]; b.setAttribute('aria-pressed', R.livelli[k]);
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
  if (R.mappa) { R.mappa.remove(); R.mappa = null; }
  R.strati.clear(); R.prevStrati.clear();
}

window.MRradar = { apri, chiudi };
})();
