// Mappa, livelli (mondo → paese → regione), linea del tempo, clic.
window.MR = window.MR || {};

(function () {
  const IMPORTANZA = { X: 0, R: 1, P: 2, G: 2.5, M: 3, C: 4, K: 5, S: 6 };
  const TIPI = { R: 'capoluogo di regione', P: 'capoluogo di provincia', M: 'meta', C: 'città', K: 'cima', S: 'passo', G: 'località', X: 'punto scelto' };
  // 3 "variabile" in grigio deciso: prima era quasi uguale a "nessun dato"
  // voto da 1 a 10 (v37): caldo = bello, grigio = variabile, blu = brutto (stessi colori di prima, con i passi in mezzo)
  const COLORI_VOTO = { 10: '#F59E0B', 9: '#FBBF24', 8: '#FCD34D', 7: '#FDE68A', 6: '#D9DEE5', 5: '#B8C2CE', 4: '#BFDBFE', 3: '#93C5FD', 2: '#60A5FA', 1: '#3B82F6' };
  // temperatura: la stessa scala dei segni e della scheda (js/simboli.js), qui a gradini per le regioni
  const SCALA_TEMP = MR.temperatura.SCALA;
  const SCALA_PIOGGIA = [[0, '#F8FAFC'], [30, '#BFDBFE'], [60, '#60A5FA'], [90, '#1D4ED8']];
  const SCALA_MM = [[0, '#F8FAFC'], [1, '#BFDBFE'], [5, '#60A5FA'], [15, '#1D4ED8']]; // giorni passati: mm caduti
  const GIORNI_SETT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const ULTIMO_DETTAGLIATO = 2; // dopodomani: oltre, solo valori giornalieri

  // si parte da "Oggi" fino alle 17, poi da "Domani"
  const stato = { livello: 'paese', paese: 'IT', regione: null, rel: new Date().getHours() < 17 ? 0 : 1, fascia: -1, colore: 'voto', luogo: null, confronto: false };
  // tema scuro del telefono o del PC: alcuni colori della mappa cambiano
  const temaScuro = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  const scuro = () => false; // aspetto sempre chiaro («Alpine Light», v31): la mappa usa i colori del tema chiaro
  const meteo = new Map(); // luogo -> {ora, r, vecchio}
  let mappa, stratoMondo, stratoRegioni, stratoSegni, stratoEvidenza, stratoVicini;
  const stratiPaese = {}; // iso -> {strato, perNome}
  let stratiRegione = {};
  // regioni lontane che non contano per l'inquadratura del paese (restano cliccabili)
  const FUORI_VISTA = { ES: ['Canarie', 'Ceuta', 'Melilla'] };
  const nomePaese = iso => { const f = MR.paesi.features.find(x => x.properties.iso === iso); return f ? f.properties.nome : iso; };
  const paesePronto = iso => MR.paesi.features.some(x => x.properties.iso === iso && x.properties.pronto);
  function paeseDi(la, lo) {
    const dentro = (x, y, an) => { let c = false; for (let i = 0, j = an.length - 1; i < an.length; j = i++) { const [xi, yi] = an[i], [xj, yj] = an[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    for (const f of MR.paesi.features) {
      const g = f.geometry, pol = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      if (pol.some(p => dentro(lo, la, p[0]))) return f.properties.iso;
    }
    return null;
  }
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (v, d) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
  const gradi = v => (v === null || v === undefined) ? '–' : Math.round(v) + '°';

  // ------------------------------------------------ sfondi in più (v37): Rilievo, Radar, Satellite
  // Rilievo: ombreggiatura calcolata qui dalle quote vere (AWS Terrain Tiles, gratis e senza chiave),
  //   messa sopra i colori delle regioni con «moltiplica», così valli e creste si vedono attraverso i colori.
  // Radar: l'ultima immagine radar di RainViewer (si aggiorna ogni 10 minuti mentre è acceso).
  // Satellite: Esri World Imagery al posto dello sfondo OpenStreetMap.
  // Si accendono e spengono da soli (anche più di uno insieme); la scelta si ricorda in questo browser.
  const Rilievo = L.GridLayer.extend({
    createTile(c, fatto) {
      const t = document.createElement('canvas'); t.width = t.height = 256;
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const x = t.getContext('2d'); x.drawImage(img, 0, 0);
          const d = x.getImageData(0, 0, 256, 256), p = d.data, h = new Float32Array(65536);
          for (let i = 0; i < 65536; i++) h[i] = p[i * 4] * 256 + p[i * 4 + 1] + p[i * 4 + 2] / 256 - 32768;
          const lat = this._map.unproject([(c.x + 0.5) * 256, (c.y + 0.5) * 256], c.z).lat;
          const passo = 40075016.7 * Math.cos(lat * Math.PI / 180) / (256 * Math.pow(2, c.z)); // metri per pixel
          const es = c.z < 7 ? 3 : c.z < 9 ? 2.2 : c.z < 11 ? 1.7 : 1.3;                  // rilievo un po' esagerato da lontano
          const zen = 50 * Math.PI / 180, az = 315 * Math.PI / 180;                       // sole da nord-ovest, alto 40°
          const q = (a, b) => h[Math.min(255, Math.max(0, b)) * 256 + Math.min(255, Math.max(0, a))];
          for (let yy = 0; yy < 256; yy++) for (let xx = 0; xx < 256; xx++) {
            const dx = (q(xx + 1, yy) - q(xx - 1, yy)) / (2 * passo) * es, dy = (q(xx, yy + 1) - q(xx, yy - 1)) / (2 * passo) * es;
            const pend = Math.atan(Math.hypot(dx, dy)), esp = Math.atan2(dy, -dx);
            const s = Math.max(0, Math.cos(zen) * Math.cos(pend) + Math.sin(zen) * Math.sin(pend) * Math.cos(az - Math.PI / 2 - esp));
            const v = Math.min(255, 255 * (0.42 + 0.72 * s)), o = (yy * 256 + xx) * 4;
            p[o] = v; p[o + 1] = v; p[o + 2] = Math.min(255, v + 4); p[o + 3] = 255;
          }
          x.putImageData(d, 0, 0);
        } catch (e) { /* tessera non leggibile: resta vuota */ }
        fatto(null, t);
      };
      img.onerror = () => fatto(null, t);
      img.src = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + c.z + '/' + c.x + '/' + c.y + '.png';
      return t;
    },
  });
  function stratiMappa(sfondoOSM) {
    const CHIAVE = 'meteo_radar_strati';
    const pr = mappa.createPane('rilievo');
    pr.style.zIndex = 450; pr.style.pointerEvents = 'none'; pr.style.mixBlendMode = 'multiply'; // sopra i colori delle regioni
    const prd = mappa.createPane('radar');
    prd.style.zIndex = 460; prd.style.pointerEvents = 'none';
    const rilievo = new Rilievo({ pane: 'rilievo', maxNativeZoom: 13, maxZoom: 18, opacity: 0.9,
      attribution: 'Rilievo <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a>' });
    const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, attribution: 'Satellite Esri, Maxar, Earthstar Geographics' });
    let radar = null, oraRadar = '', giro = null;
    const accesi = { rilievo: true, radar: false, satellite: false };
    try { Object.assign(accesi, JSON.parse(localStorage.getItem(CHIAVE) || '{}')); } catch (e) { /* niente */ }

    const box = document.createElement('div');
    box.className = 'strati-mappa hud';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Sfondi della mappa');
    const voci = [['radar', 'Radar', 'M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M12 12l6-6M5.6 18.4a9 9 0 1 1 12.8 0M8.5 15.5a5 5 0 1 1 7 0'],
      ['satellite', 'Satellite', 'M3.7 10.7l3-3a1 1 0 0 1 1.4 0l2.6 2.6a1 1 0 0 1 0 1.4l-3 3a1 1 0 0 1 -1.4 0l-2.6-2.6a1 1 0 0 1 0-1.4zM6 8l3-3M8 10l1.5 1.5M14.5 17.5l3-3M15 21a6 6 0 0 0 6-6'],
      ['rilievo', 'Rilievo', 'M3 20l6-10 4 6 2-3 6 7z']];
    const bottoni = voci.map(([k, nome, d]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.strato = k; b.title = nome; // sul telefono si vede solo il disegno
      b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>' +
        '<span>' + nome + '</span>' + (k === 'radar' ? '<span class="ora-radar"></span>' : '');
      b.addEventListener('click', () => { accesi[k] = !accesi[k]; applica(); try { localStorage.setItem(CHIAVE, JSON.stringify(accesi)); } catch (e) { /* niente */ } });
      box.appendChild(b);
      return b;
    });
    document.querySelector('.corpo').appendChild(box);

    async function caricaRadar() {
      try {
        const r = await fetch('https://api.rainviewer.com/public/weather-maps.json');
        const j = await r.json();
        const f = j.radar.past[j.radar.past.length - 1];
        const url = j.host + f.path + '/256/{z}/{x}/{y}/2/1_1.png';
        if (radar) radar.setUrl(url);
        else radar = L.tileLayer(url, { pane: 'radar', opacity: 0.8, maxNativeZoom: 7, maxZoom: 18,
          attribution: 'Radar <a href="https://www.rainviewer.com/">RainViewer</a>' });
        const d = new Date(f.time * 1000);
        oraRadar = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      } catch (e) { oraRadar = 'non disponibile'; }
    }
    async function applica() {
      if (accesi.satellite) { mappa.removeLayer(sfondoOSM); satellite.addTo(mappa); }
      else { mappa.removeLayer(satellite); sfondoOSM.addTo(mappa); }
      if (accesi.rilievo) rilievo.addTo(mappa); else mappa.removeLayer(rilievo);
      if (accesi.radar) {
        if (!radar) await caricaRadar();
        if (radar && accesi.radar) radar.addTo(mappa);
        if (!giro) giro = setInterval(() => { if (accesi.radar) caricaRadar().then(segna); }, 10 * 60 * 1000);
      } else {
        if (radar) mappa.removeLayer(radar);
        if (giro) { clearInterval(giro); giro = null; }
      }
      segna();
    }
    function segna() {
      bottoni.forEach(b => b.setAttribute('aria-pressed', String(!!accesi[b.dataset.strato])));
      const o = box.querySelector('.ora-radar');
      if (o) o.textContent = accesi.radar && oraRadar ? oraRadar : '';
    }
    applica();
  }

  // ------------------------------------------------ avvio
  function avvia() {
    mappa = L.map('mappa', { zoomControl: true, minZoom: 2, worldCopyJump: true, attributionControl: true, zoomSnap: 0.25 });
    // Sfondo OpenStreetMap, reso grigio e chiaro (CARTO dal 2026 chiede una chiave)
    // crossOrigin: le tessere arrivano "in chiaro", così salvate nel telefono pesano quanto sono (20-40 KB)
    // e non 8 MB l'una come succede alle tessere "a scatola chiusa".
    // "Colora le regioni per" sta nel dock in basso, con giorni e fasce (stile «Tactical Glass», v30)
    divisore();
    const sfondoOSM = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 14, className: 'sfondo', crossOrigin: true,
    }).addTo(mappa);
    stratiMappa(sfondoOSM);
    // la vecchia memoria dello sfondo (fino alla versione 19) occupava GB: si butta subito
    if (window.caches) caches.delete('mr-sfondo').catch(() => null);
    setTimeout(() => MR.meteo.pulisciMemoria(), 8000);
    stratoSegni = L.layerGroup().addTo(mappa);
    stratoEvidenza = L.layerGroup().addTo(mappa);
    // tocco lungo (telefono) o tasto destro (PC): scegli un punto qualsiasi (anche dal livello Mondo)
    mappa.on('contextmenu', e => MR.preferiti.puntoScelto(mappa, e.latlng, paeseDi(e.latlng.lat, e.latlng.lng)));
    // se il riquadro della mappa cambia misura (telefono, pannello), la mappa se ne accorge;
    // e se non l'hai ancora toccata dopo l'ultima inquadratura si re-inquadra, così non resta tagliata
    if (window.ResizeObserver) new ResizeObserver(() => {
      mappa.invalidateSize();
      if (inquadratura) mappa.fitBounds(inquadratura.b, { padding: inquadratura.pad, animate: false });
    }).observe($('mappa'));
    const toccata = () => { inquadratura = null; };
    ['pointerdown', 'wheel', 'keydown'].forEach(t => mappa.getContainer().addEventListener(t, toccata, { passive: true }));
    disegnaMondo();
    costruisciLineaDelTempo();
    $('colore').addEventListener('change', e => { stato.colore = e.target.value; ridisegna(); });
    $('indietro').addEventListener('click', indietro);
    mappa.on('zoomend moveend', () => {
      if (stato.livello === 'regione') mostraSegniRegione();
      else if (stato.livello === 'paese') disegnaSegni(segniPaese(), true);
    });
    $('info-apri').addEventListener('click', apriInfo);
    $('info-fonti').addEventListener('click', apriInfo);
    $('contatore').addEventListener('click', apriInfo);
    // se cambia il tema (chiaro/scuro) mentre la pagina è aperta, si ridisegna
    if (temaScuro.addEventListener) temaScuro.addEventListener('change', () => {
      stratoMondo.setStyle(stileMondo);
      if (stratoVicini) stratoVicini.setStyle(stileVicini);
      if (stato.luogo) evidenzia(stato.luogo);
      ridisegna();
    });
    document.addEventListener('mr-contatore', aggiornaContatore);
    document.addEventListener('mr-stato', e => avviso(e.detail, true));
    // la scheda ha calcolato la media di tutti i modelli: la mappa mostra la stessa
    document.addEventListener('mr-scheda', e => {
      meteo.set(e.detail.luogo, e.detail.v);
      coloraRegioni();
      if (stato.livello === 'regione') disegnaSegni(ultimiVisibili);
      else if (stato.livello === 'paese') disegnaSegni(segniPaese(), true);
    });
    $('confronto-apri').addEventListener('click', apriConfronto);
    document.addEventListener('mr-confronto', contaConfronto);
    // un preferito nuovo fuori elenco (rifugio cercato, punto scelto) compare sulla mappa della sua regione
    document.addEventListener('mr-preferiti', () => { if (stato.livello === 'regione') mostraSegniRegione(); });
    contaConfronto();
    aggiornaContatore();
    apriPaese('IT').then(() => {
      // i preferiti e il confronto possono stare in altri paesi pronti: si caricano i loro elenchi
      caricaPaesiUsati();
      MR.ricerca.avvia({ apri: apriLuogo });
      MR.preferiti.avvia({ apri: apriLuogo, gestisci: apriGestione });
    });
    setInterval(() => { if (stato.livello !== 'mondo') carica(); }, 10 * 60 * 1000);
    // senza rete: si dice chiaramente e si mostrano gli ultimi dati salvati; al ritorno si aggiorna
    const segnaRete = () => document.body.classList.toggle('senza-rete', !navigator.onLine);
    window.addEventListener('offline', () => { segnaRete(); avviso('Senza rete: vedi gli ultimi dati salvati, con la loro ora.', true); });
    window.addEventListener('online', () => { segnaRete(); avviso('Rete tornata: aggiorno…', true); if (stato.livello !== 'mondo') carica(); });
    segnaRete();
    // pagina pubblicata: la pagina e lo sfondo già visto restano nel telefono (non con il doppio clic sul PC)
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => null);
  }

  // Divisore tra mappa e pannello (solo PC): la larghezza scelta si ricorda, una per la scheda di un posto
  // e una per gli elenchi. La mappa si adatta da sola (ResizeObserver qui sopra), i grafici con l'evento resize.
  function divisore() {
    const d = $('divisore'), p = $('pannello'), corpo = document.querySelector('.corpo');
    if (!d || !corpo) return;
    const quale = () => p.classList.contains('scheda') ? ['mr_largo_scheda', '--largo-scheda'] : ['mr_largo_pannello', '--largo-pannello'];
    for (const [k, v] of [['mr_largo_scheda', '--largo-scheda'], ['mr_largo_pannello', '--largo-pannello']]) {
      let n = 0;
      try { n = +localStorage.getItem(k) || 0; } catch (e) { /* niente */ }
      if (n) corpo.style.setProperty(v, n + 'px');
    }
    // il pannello resta tra 300 px e la larghezza che lascia almeno 320 px di mappa
    const metti = (w, salva) => {
      const [k, v] = quale();
      w = Math.round(Math.max(300, Math.min(w, corpo.clientWidth - 320)));
      corpo.style.setProperty(v, w + 'px');
      if (salva) try { localStorage.setItem(k, String(w)); } catch (e) { /* niente */ }
    };
    const avvisaGrafici = () => window.dispatchEvent(new Event('resize'));
    d.addEventListener('pointerdown', e => {
      e.preventDefault();
      d.setPointerCapture(e.pointerId);
      document.body.classList.add('trascino');
      const muovi = ev => metti(corpo.getBoundingClientRect().right - ev.clientX, false);
      const lascia = () => {
        d.removeEventListener('pointermove', muovi); d.removeEventListener('pointerup', lascia); d.removeEventListener('pointercancel', lascia);
        document.body.classList.remove('trascino');
        metti(p.getBoundingClientRect().width, true);
        avvisaGrafici();
      };
      d.addEventListener('pointermove', muovi); d.addEventListener('pointerup', lascia); d.addEventListener('pointercancel', lascia);
    });
    d.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      metti(p.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 40 : -40), true);
      avvisaGrafici();
    });
    d.addEventListener('dblclick', () => {
      const [k, v] = quale();
      corpo.style.removeProperty(v);
      try { localStorage.removeItem(k); } catch (e) { /* niente */ }
      avvisaGrafici();
    });
  }

  function caricaScript(src) {
    return new Promise((ok, ko) => {
      if (document.querySelector('script[src="' + src + '"]')) return ok();
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Non trovo ' + src));
      document.head.appendChild(s);
    });
  }

  // ------------------------------------------------ livello 1: mondo
  function stileMondo(f) {
    if (f.properties.pronto) return scuro() ? { color: '#60A5FA', weight: 1, fillColor: '#1E3A8A', fillOpacity: 0.5 } : { color: '#1D4ED8', weight: 1, fillColor: '#DBEAFE', fillOpacity: 0.5 };
    return scuro() ? { color: '#475569', weight: 0.6, fillColor: '#1E293B', fillOpacity: 0.5 } : { color: '#94A3B8', weight: 0.6, fillColor: '#E2E8F0', fillOpacity: 0.6 };
  }
  function stileVicini() {
    return scuro() ? { color: '#60A5FA', weight: 1.2, fillColor: '#1E3A8A', fillOpacity: 0.45 } : { color: '#3B82F6', weight: 1.2, fillColor: '#BFDBFE', fillOpacity: 0.5 };
  }
  function disegnaMondo() {
    stratoMondo = L.geoJSON(MR.paesi, {
      style: stileMondo,
      onEachFeature: (f, l) => {
        l.bindTooltip(esc(f.properties.nome) + (f.properties.pronto ? '' : ' · in arrivo'), { sticky: true });
        if (f.properties.pronto) l.on('click', () => apriPaese(f.properties.iso));
      },
    });
  }

  // inquadra un paese o una regione, e se lo ricorda finché non tocchi la mappa (vedi ResizeObserver in avvia)
  let inquadratura = null;
  function inquadra(b, pad) {
    inquadratura = { b, pad };
    mappa.invalidateSize();
    mappa.fitBounds(b, { padding: pad });
  }

  function apriMondo() {
    inquadratura = null;
    stato.livello = 'mondo'; stato.regione = null; stato.luogo = null; stato.confronto = false;
    if (stratoRegioni) mappa.removeLayer(stratoRegioni);
    if (stratoVicini) mappa.removeLayer(stratoVicini);
    stratoSegni.clearLayers(); stratoEvidenza.clearLayers();
    stratoMondo.addTo(mappa);
    mappa.setView([47, 10], 4); // i paesi pronti sono in Europa
    briciole(); pannelloMondo(); comandiAttivi(false);
  }
  function comandiAttivi(si) {
    document.querySelectorAll('.tempo button, .tempo select').forEach(b => { if (!si) b.disabled = true; });
    if (si) costruisciLineaDelTempo();
    $('colore').disabled = !si;
  }

  // ------------------------------------------------ livello 2: paese
  // carica regioni e luoghi di un paese (una volta sola); ogni luogo sa di che paese è
  async function caricaDatiPaese(iso) {
    await caricaScript('dati/regioni/' + iso + '.js?v=37');
    await caricaScript('dati/luoghi/' + iso + '.js?v=37');
    MR.luoghi[iso].forEach(l => { l.paese = iso; });
    MR.osservazioni.prepara(iso); // stazioni del paese, in sottofondo
  }
  async function caricaPaesiUsati() {
    const usati = new Set();
    MR.preferiti.tutti().forEach(x => { if (x.l.paese) usati.add(x.l.paese); });
    MR.confronto.paesi().forEach(p => usati.add(p));
    for (const iso of usati) if (paesePronto(iso)) { try { await caricaDatiPaese(iso); } catch (e) { /* si va avanti */ } }
    MR.preferiti.ricollega();
  }
  async function apriPaese(iso) {
    try { await caricaDatiPaese(iso); } catch (e) { avviso(e.message); return; }
    stato.livello = 'paese'; stato.paese = iso; stato.regione = null; stato.luogo = null; stato.confronto = false;
    if (mappa.hasLayer(stratoMondo)) mappa.removeLayer(stratoMondo);
    if (stratoRegioni && mappa.hasLayer(stratoRegioni)) mappa.removeLayer(stratoRegioni);
    if (!stratiPaese[iso]) {
      const perNome = {};
      const strato = L.geoJSON(MR.regioni[iso], {
        style: () => ({ color: '#64748B', weight: 1, fillColor: '#F8FAFC', fillOpacity: 0.55 }),
        onEachFeature: (f, l) => {
          perNome[f.properties.nome] = l;
          l.on('click', () => apriRegione(f.properties.nome));
        },
      });
      stratiPaese[iso] = { strato, perNome };
    }
    stratoRegioni = stratiPaese[iso].strato;
    stratiRegione = stratiPaese[iso].perNome;
    disegnaVicini();
    stratoRegioni.addTo(mappa);
    comandiAttivi(true);
    inquadra(limitiPaese(iso), [10, 10]);
    briciole();
    ridisegna();
    carica();
  }
  function limitiPaese(iso) {
    const fuori = FUORI_VISTA[iso] || [];
    const b = L.latLngBounds([]);
    Object.entries(stratiRegione).forEach(([n, l]) => { if (!fuori.includes(n)) b.extend(l.getBounds()); });
    return b.isValid() ? b : stratoRegioni.getBounds();
  }
  // gli altri paesi pronti restano visibili e cliccabili attorno al paese aperto
  function disegnaVicini() {
    if (stratoVicini) mappa.removeLayer(stratoVicini);
    stratoVicini = L.geoJSON({ type: 'FeatureCollection', features: MR.paesi.features.filter(f => f.properties.pronto && f.properties.iso !== stato.paese) }, {
      style: stileVicini,
      onEachFeature: (f, l) => {
        l.bindTooltip(esc(f.properties.nome) + ' · clicca per aprire', { sticky: true });
        l.on('click', () => apriPaese(f.properties.iso));
      },
    }).addTo(mappa);
    stratoVicini.bringToBack();
  }

  function capoluoghi() {
    return MR.luoghi[stato.paese].filter(l => l.t === 'R');
  }
  // vista del paese: come nelle regioni, i simboli che si sovrappongono si nascondono finché non ingrandisci
  function segniPaese() {
    return visibiliSenzaSovrapposizioni(capoluoghi(), true);
  }

  // ------------------------------------------------ livello 3: regione
  function apriRegione(nome) {
    stato.livello = 'regione'; stato.regione = nome; stato.luogo = null; stato.confronto = false;
    const l = stratiRegione[nome];
    briciole();
    inquadra(l.getBounds(), [20, 20]);
    ridisegna();
    // mostraSegniRegione parte da solo a fine zoom; se la vista non cambia lo chiamo io
    setTimeout(mostraSegniRegione, 350);
  }

  function luoghiRegione() {
    return MR.luoghi[stato.paese].filter(l => l.r === stato.regione).concat(MR.preferiti.extraInRegione(stato.regione, stato.paese))
      .sort((a, b) => IMPORTANZA[a.t] - IMPORTANZA[b.t]);
  }

  // Scritte sovrapposte: si nascondono le meno importanti finché non ingrandisci.
  function visibiliSenzaSovrapposizioni(luoghi, compatto) {
    const scatole = [], visibili = [];
    const vista = mappa.getBounds().pad(0.05);
    for (const l of luoghi) {
      if (!vista.contains([l.la, l.lo])) continue;
      const p = mappa.latLngToContainerPoint([l.la, l.lo]);
      const b = { x1: p.x - 4, y1: p.y - 14, x2: p.x + (compatto ? 62 : larghezzaSegno(l)), y2: p.y + 14 };
      if (scatole.some(s => b.x1 < s.x2 && b.x2 > s.x1 && b.y1 < s.y2 && b.y2 > s.y1)) continue;
      scatole.push(b); visibili.push(l);
    }
    return visibili;
  }
  function larghezzaSegno(l) { return 70 + l.n.length * 6.6; }

  let ultimiVisibili = [];
  function mostraSegniRegione() {
    if (stato.livello !== 'regione') return;
    ultimiVisibili = visibiliSenzaSovrapposizioni(luoghiRegione());
    disegnaSegni(ultimiVisibili);
    const nascosti = luoghiRegione().length - ultimiVisibili.length;
    if (!stato.luogo && !stato.confronto) pannelloRegione(nascosti);
    carica();
  }

  // ------------------------------------------------ meteo
  let caricando = false, daRifare = false;
  async function carica() {
    if (caricando) { daRifare = true; return; }
    caricando = true;
    const punti = stato.livello === 'paese' ? capoluoghi() : stato.livello === 'regione' ? ultimiVisibili : [];
    const servono = punti.filter(p => { const m = meteo.get(p); return !m || Date.now() - m.ora > 60 * 60 * 1000; });
    if (servono.length) {
      avviso('Scarico il meteo di ' + servono.length + ' luoghi…', true);
      const ris = await MR.meteo.perPunti(servono, msg => avviso(msg));
      ris.forEach((v, p) => meteo.set(p, v));
      if (!document.querySelector('#avviso.errore')) avviso('');
      costruisciLineaDelTempo();
      ridisegna();
    }
    caricando = false;
    if (daRifare) { daRifare = false; carica(); }
  }

  function giornoDi(l) {
    const m = meteo.get(l);
    if (!m) return null;
    return m.r.giorni.find(g => g.rel === stato.rel) || null;
  }
  function fasciaDi(l) {
    const g = giornoDi(l);
    if (!g) return null;
    return (stato.fascia < 0 || stato.rel > ULTIMO_DETTAGLIATO) ? g.giornata : g.fasce[stato.fascia];
  }
  function tempMostrata(s) { return stato.fascia < 0 || stato.rel > ULTIMO_DETTAGLIATO ? s.tmax : s.tmedia; }

  // ------------------------------------------------ disegno
  function ridisegna() {
    if (stato.livello === 'mondo') return;
    coloraRegioni();
    if (stato.livello === 'paese') { disegnaSegni(segniPaese(), true); if (stato.confronto) { /* resta */ } else if (stato.luogo) pannelloLuogo(stato.luogo); else pannelloPaese(); }
    else if (stato.livello === 'regione') { disegnaSegni(ultimiVisibili); if (stato.confronto) { /* resta il confronto */ } else if (stato.luogo) pannelloLuogo(stato.luogo); else pannelloRegione(); }
    legenda();
  }

  function coloraRegioni() {
    if (!stratoRegioni) return;
    const cap = {};
    capoluoghi().forEach(c => { cap[c.r] = c; });
    const sc = scuro();
    stratoRegioni.eachLayer(l => {
      const nome = l.feature.properties.nome;
      const s = cap[nome] && fasciaDi(cap[nome]);
      const scelta = stato.livello === 'regione' && nome === stato.regione;
      // senza dati: niente colore, solo il bordo tratteggiato (così non si confonde con "variabile")
      const fill = s ? colorePer(s) : null;
      if (stato.livello === 'regione') {
        l.setStyle({ color: scelta ? (sc ? '#F8FAFC' : '#0F172A') : '#94A3B8', weight: scelta ? 2 : 0.8, dashArray: !scelta && !fill ? '4 4' : null,
          fillColor: scelta ? (sc ? '#0F172A' : '#FFFFFF') : (fill || '#FFFFFF'), fillOpacity: scelta ? 0.25 : (fill ? 0.35 : 0) });
      } else {
        l.setStyle({ color: '#64748B', weight: 1, dashArray: fill ? null : '4 4', fillColor: fill || '#FFFFFF', fillOpacity: fill ? 0.7 : 0 });
      }
      const testo = '<strong>' + esc(nome) + '</strong>' + (s ? '<br>' + esc(cap[nome].n) + ': ' + MR.simboli.nomi[s.simbolo] + ', ' + gradi(tempMostrata(s)) : '');
      l.bindTooltip(testo, { sticky: true });
    });
  }

  function colorePer(s) {
    if (stato.colore === 'temperatura') return scala(SCALA_TEMP, tempMostrata(s));
    if (stato.colore === 'pioggia') return stato.rel < 0 ? scala(SCALA_MM, s.mm) : scala(SCALA_PIOGGIA, s.prob);
    return COLORI_VOTO[s.voto] || null;
  }
  function scala(stops, v) {
    if (v === null || v === undefined) return null;
    let c = stops[0][1];
    for (const [s, col] of stops) if (v >= s) c = col;
    return c;
  }

  function disegnaSegni(luoghi, compatto) {
    stratoSegni.clearLayers();
    for (const l of luoghi) {
      const s = fasciaDi(l);
      const m = meteo.get(l);
      const icona = s ? MR.simboli.svg(s.simbolo, s.notte, 20) : '<span class="attesa" aria-label="in attesa"></span>';
      const t = s ? gradi(tempMostrata(s)) : '';
      // il segno si colora con la temperatura che mostra (scritta scura o bianca, quella che si legge meglio)
      const tc = s ? MR.temperatura.colore(tempMostrata(s)) : null;
      const html = '<div class="segno' + (l.e ? ' esposto' : '') + (m && m.vecchio ? ' vecchio' : '') + (tc ? ' colorato' : '') + '"' +
        (tc ? ' style="--tc:' + tc + ';--tt:' + MR.temperatura.testo(tc) + '"' : '') + '>' +
        (l.e ? '<span class="tri" title="temperatura calcolata alla quota del posto"></span>' : '<span class="pt"></span>') +
        icona + '<b>' + t + '</b>' + (compatto ? '' : '<span class="nome">' + esc(l.n) + '</span>') + '</div>';
      const mk = L.marker([l.la, l.lo], {
        icon: L.divIcon({ className: 'mr-segno', html, iconSize: [compatto ? 70 : larghezzaSegno(l), 28], iconAnchor: [6, 14] }),
        keyboard: true, title: l.n,
      });
      if (compatto) mk.bindTooltip(esc(l.r) + ' · ' + esc(l.n) + (s ? ': ' + MR.simboli.nomi[s.simbolo] : ''), { direction: 'top', offset: [20, -12] });
      mk.on('click', () => {
        if (stato.livello === 'paese') apriRegione(l.r);
        else { stato.luogo = l; stato.confronto = false; evidenzia(l); pannelloLuogo(l); }
      });
      stratoSegni.addLayer(mk);
    }
  }

  // ------------------------------------------------ linea del tempo
  function etichettaGiorno(rel, data) {
    if (rel === -1) return 'Ieri';
    if (rel === 0) return 'Oggi';
    if (rel === 1) return 'Domani';
    if (rel === 2) return 'Dopodomani';
    const d = new Date(data + 'T12:00:00');
    return GIORNI_SETT[d.getDay()] + ' ' + d.getDate();
  }
  function costruisciLineaDelTempo() {
    const qualsiasi = [...meteo.values()][0];
    let giorni;
    if (qualsiasi) giorni = qualsiasi.r.giorni.map(g => ({ rel: g.rel, data: g.data }));
    else {
      giorni = [];
      for (let r = -4; r <= 7; r++) { const d = new Date(Date.now() + r * 86400000); giorni.push({ rel: r, data: d.toISOString().slice(0, 10) }); }
    }
    giorni = giorni.filter(g => g.rel >= -4 && g.rel <= 7);
    const box = $('giorni');
    box.innerHTML = '';
    const gruppi = [['passati', g => g.rel < 0], ['dettaglio', g => g.rel >= 0 && g.rel <= ULTIMO_DETTAGLIATO], ['lungo', g => g.rel > ULTIMO_DETTAGLIATO]];
    for (const [classe, filtro] of gruppi) {
      const gr = document.createElement('div');
      gr.className = 'gruppo ' + classe;
      giorni.filter(filtro).forEach(g => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = etichettaGiorno(g.rel, g.data);
        b.setAttribute('aria-pressed', String(g.rel === stato.rel));
        b.title = g.rel < 0 ? 'Giorni passati (ricostruzione del servizio previsioni)' : g.rel > ULTIMO_DETTAGLIATO ? 'Solo valori giornalieri' : 'Previsione dettagliata';
        b.addEventListener('click', () => { stato.rel = g.rel; costruisciLineaDelTempo(); ridisegna(); });
        gr.appendChild(b);
      });
      box.appendChild(gr);
    }
    const fasce = $('fasce');
    fasce.innerHTML = '';
    const opzioni = [[-1, 'Giornata intera']].concat(MR.previsione.FASCE.map((f, i) => [i, f.nome]));
    const soloGiorno = stato.rel > ULTIMO_DETTAGLIATO;
    opzioni.forEach(([i, nome]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = nome;
      b.disabled = soloGiorno && i >= 0;
      b.setAttribute('aria-pressed', String((soloGiorno ? -1 : stato.fascia) === i));
      b.addEventListener('click', () => { stato.fascia = i; costruisciLineaDelTempo(); ridisegna(); });
      fasce.appendChild(b);
    });
    // sul telefono la fila dei giorni scorre: il giorno scelto deve vedersi (prima si vedevano solo i giorni passati)
    const sel = box.querySelector('[aria-pressed="true"]');
    if (sel && box.scrollWidth > box.clientWidth) {
      const r = sel.getBoundingClientRect(), c = box.getBoundingClientRect();
      if (r.left < c.left || r.right > c.right) box.scrollLeft += r.left - c.left - 40;
    }
  }

  // ------------------------------------------------ pannello laterale
  function etichettaMostrata() {
    const g = $('giorni').querySelector('[aria-pressed="true"]');
    const f = stato.fascia < 0 || stato.rel > ULTIMO_DETTAGLIATO ? 'giornata intera' : MR.previsione.FASCE[stato.fascia].nome.toLowerCase();
    return (g ? g.textContent : '') + ' · ' + f;
  }
  function fonteGiorno() {
    return stato.rel < 0 ? 'Giorni passati: ricostruzione del servizio previsioni (la pioggia è calcolata, non misurata).'
      : 'Media di ' + MR.meteo.MODELLI_MAPPA.length + ' famiglie di modelli; per i posti di cui hai aperto la scheda, media di tutti i modelli (come nella scheda).';
  }
  // il pannello torna in cima quando cambia ciò che mostra (non quando si aggiornano i dati della stessa vista)
  let vistaPannello = '';
  function inCima(vista) {
    if (vista !== vistaPannello) { $('pannello').scrollTop = 0; vistaPannello = vista; }
  }
  function pannelloMondo() {
    pannelloNormale();
    inCima('mondo');
    const pronti = MR.paesi.features.filter(f => f.properties.pronto).map(f => f.properties.nome).sort((a, b) => a.localeCompare(b, 'it'));
    $('pannello').innerHTML = '<h2>Mondo</h2><p>Clicca un paese colorato in blu per aprirlo. Pronti: ' + esc(pronti.join(', ')) + '.</p>' +
      '<p class="nota">Gli altri paesi si possono già cercare con la ricerca in alto, o scegliendo un punto sulla mappa con il tasto destro (tocco lungo sul telefono).</p>';
  }
  function pannelloPaese() {
    pannelloNormale();
    inCima('paese:' + stato.paese);
    const righe = capoluoghi().map(c => ({ c, s: fasciaDi(c) })).filter(x => x.s)
      .sort((a, b) => (b.s.voto - a.s.voto) || (tempMostrata(b.s) - tempMostrata(a.s)));
    const nascosti = capoluoghi().length - segniPaese().length;
    $('pannello').innerHTML = '<h2>' + esc(nomePaese(stato.paese)) + ' · ' + esc(etichettaMostrata()) + '</h2>' +
      '<p class="nota">Simbolo e temperatura ' + (stato.fascia < 0 ? 'massima' : 'media') + ' del capoluogo. Clicca una regione per vedere città e mete.' +
      (nascosti > 0 ? ' ' + nascosti + ' simboli nascosti per non sovrapporsi: ingrandisci la mappa o usa l\'elenco qui sotto.' : '') + '</p>' +
      '<h3>Dove farà più bello</h3><ol class="classifica">' +
      righe.map(x => '<li><button type="button" data-r="' + esc(x.c.r) + '">' + MR.simboli.svg(x.s.simbolo, x.s.notte, 18) +
        '<span>' + esc(x.c.r) + '</span><span class="dx">' + gradi(tempMostrata(x.s)) + ' · ' + x.s.voto + '/10</span></button></li>').join('') +
      '</ol><p class="nota">' + esc(fonteGiorno()) + ' ' + infoAggiornamento(capoluoghi()) + '</p>';
    $('pannello').querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => apriRegione(b.dataset.r)));
    legenda();
  }
  function pannelloRegione(nascosti) {
    pannelloNormale();
    inCima('regione:' + stato.paese + ':' + stato.regione);
    const tutti = luoghiRegione();
    const righe = ultimiVisibili.map(l => ({ l, s: fasciaDi(l) })).filter(x => x.s)
      .sort((a, b) => tempMostrata(b.s) - tempMostrata(a.s));
    const n = nascosti !== undefined ? nascosti : tutti.length - ultimiVisibili.length;
    $('pannello').innerHTML = '<h2>' + esc(stato.regione) + ' · ' + esc(etichettaMostrata()) + '</h2>' +
      '<p class="nota">' + ultimiVisibili.length + ' luoghi sulla mappa' + (n > 0 ? ', ' + n + ' nascosti: ingrandisci per vederli' : '') + '. Clicca un luogo per i dettagli (elenco dal più caldo).</p>' +
      '<ul class="elenco">' + righe.map(x => '<li><button type="button" data-i="' + tutti.indexOf(x.l) + '">' +
        MR.simboli.svg(x.s.simbolo, x.s.notte, 18) + '<span>' + esc(x.l.n) + '</span><span class="dx">' +
        (typeof x.l.q === 'number' ? Math.round(x.l.q) + ' m · ' : '') + gradi(tempMostrata(x.s)) + '</span></button></li>').join('') + '</ul>' +
      '<p class="nota">' + esc(fonteGiorno()) + ' ' + infoAggiornamento(ultimiVisibili) + '</p>';
    $('pannello').querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => { stato.luogo = tutti[+b.dataset.i]; pannelloLuogo(stato.luogo); }));
    legenda();
  }
  function pannelloNormale() {
    if (MR.scheda.aperta()) MR.scheda.chiudi();
    $('pannello').className = '';
  }
  // Scheda dettagliata (fase 2): se è già aperta sullo stesso luogo si ridisegna senza riscaricare.
  function contestoScheda() {
    return {
      rel: stato.rel, regione: stato.regione,
      scegliGiorno: rel => { stato.rel = rel; costruisciLineaDelTempo(); ridisegna(); },
      torna: () => { stato.luogo = null; stratoEvidenza.clearLayers(); if (stato.livello === 'regione') pannelloRegione(); else pannelloPaese(); },
    };
  }
  function pannelloLuogo(l) {
    const a = MR.scheda.aperta();
    vistaPannello = ''; // tornando all'elenco, l'elenco riparte dall'alto
    if (a && a.luogo === l) MR.scheda.aggiorna(contestoScheda());
    else MR.scheda.apri(l, contestoScheda());
  }

  // ------------------------------------------------ aprire un luogo qualsiasi (ricerca, preferiti, punto scelto)
  async function apriLuogo(l) {
    // il paese del luogo: quello scritto nel luogo, se no quello in cui cade il punto
    let iso = l.paese || paeseDi(l.la, l.lo);
    if (iso && !l.paese) l.paese = iso;
    if (iso && paesePronto(iso) && (iso !== stato.paese || stato.livello === 'mondo')) await apriPaese(iso);
    else if (stato.livello === 'mondo') await apriPaese(stato.paese);
    stato.confronto = false;
    const mioPaese = iso === stato.paese;
    const reg = !mioPaese ? null : (l.r && stratiRegione[l.r]) ? l.r : MR.preferiti.regioneDi(l.la, l.lo, stato.paese);
    // un posto cercato o scelto prende il nome della regione della mappa (così compare anche lì)
    if (reg && (l.t === 'G' || l.t === 'X') && l.r !== reg) { l.r = reg; if (MR.preferiti.contiene(l)) MR.preferiti.aggiornaCopia(l); }
    if (reg && (stato.livello !== 'regione' || stato.regione !== reg)) apriRegione(reg);
    else if (!reg) { stato.livello = 'paese'; stato.regione = null; briciole(); inquadratura = null; mappa.setView([l.la, l.lo], 9); }
    stato.luogo = l;
    evidenzia(l);
    pannelloLuogo(l);
  }
  function evidenzia(l) {
    stratoEvidenza.clearLayers();
    L.circleMarker([l.la, l.lo], { radius: 16, color: scuro() ? '#60A5FA' : '#1D4ED8', weight: 3, fill: false, interactive: false }).addTo(stratoEvidenza);
  }

  // pannelli "sopra" la mappa (preferiti, confronto, info): funzionano a ogni livello, anche Mondo
  function apriPannelloExtra() {
    stato.confronto = true; stato.luogo = null; vistaPannello = '';
    stratoEvidenza.clearLayers();
    if (MR.scheda.aperta()) MR.scheda.chiudi();
    $('pannello').scrollTop = 0;
  }
  function chiudiPannelloExtra() {
    stato.confronto = false;
    if (stato.livello === 'mondo') pannelloMondo(); else ridisegna();
  }
  function apriGestione() {
    apriPannelloExtra();
    MR.preferiti.gestisci({ chiudi: chiudiPannelloExtra });
  }

  // ------------------------------------------------ confronto tra località
  function contaConfronto() {
    const n = MR.confronto.leggi().length;
    $('confronto-apri').textContent = 'Confronto' + (n ? ' (' + n + ')' : '');
  }
  function apriConfronto() {
    apriPannelloExtra();
    MR.confronto.mostra({ paese: stato.paese, apriLuogo: l => apriLuogo(l), chiudi: chiudiPannelloExtra });
  }

  // ------------------------------------------------ informazioni: fonti, licenze, chiamate, memoria
  async function apriInfo() {
    apriPannelloExtra();
    const p = $('pannello');
    p.className = 'scheda aperta';
    const c = MR.meteo.contatore(), Lm = MR.meteo.LIMITI;
    const n = v => Math.round(v).toLocaleString('it-IT');
    const versione = ((document.querySelector('script[src*="js/mappa.js"]') || {}).src || '').match(/v=(\d+)/);
    p.innerHTML = '<div class="scheda-testa"><button type="button" class="maniglia" id="maniglia" aria-label="Apri o chiudi"></button>' +
      '<button type="button" class="link" id="torna">‹ Torna alla mappa</button><h2>Informazioni</h2></div>' +
      '<h3>Chiamate al servizio meteo</h3>' +
      '<p class="nota">Open-Meteo è gratuito fino a 10.000 chiamate al giorno per connessione. Qui si contano quelle fatte da questo dispositivo; la pagina rallenta da sola prima del limite.</p>' +
      '<table class="dati"><tbody><tr><th>Ultime 24 ore</th><td>' + n(c.giorno) + ' / 10.000</td></tr>' +
      '<tr><th>Ultima ora</th><td>' + n(c.ora) + ' (freno a ' + n(Lm.ora) + ')</td></tr>' +
      '<tr><th>Ultimo minuto</th><td>' + n(c.minuto) + ' (freno a ' + n(Lm.minuto) + ')</td></tr></tbody></table>' +
      '<p class="nota">Più o meno: aprire l\'Italia costa 70 chiamate, una regione 40–60, la scheda di un posto 60 la prima volta (poi resta in memoria per un\'ora).</p>' +
      '<h3>Memoria usata in questo dispositivo</h3><p class="nota" id="info-memoria">Calcolo…</p>' +
      '<div class="riga-bottoni"><button type="button" class="bottone-piccolo" id="svuota">Svuota la memoria (i preferiti restano)</button></div>' +
      '<h3>Fonti e licenze</h3><p class="nota">' + $('fonti-complete').innerHTML + '</p>' +
      (versione ? '<p class="nota">Versione della pagina: ' + versione[1] + '.</p>' : '');
    $('torna').addEventListener('click', chiudiPannelloExtra);
    $('maniglia').addEventListener('click', () => p.classList.toggle('aperta'));
    const mostraMemoria = async () => {
      const box = $('info-memoria');
      if (!box) return;
      try {
        const e = await navigator.storage.estimate();
        box.textContent = 'Circa ' + Math.max(1, Math.round(e.usage / 1e6)).toLocaleString('it-IT') + ' MB: pagina per l\'uso senza rete, sfondo della mappa già visto (al massimo circa 15 MB) e ultimi dati meteo (si cancellano da soli dopo 10 giorni).';
      } catch (er) { box.textContent = 'Il browser non dice quanta memoria usa.'; }
    };
    mostraMemoria();
    $('svuota').addEventListener('click', async () => {
      try {
        if (window.caches) { await caches.delete('mr-sfondo-2'); await caches.delete('mr-sfondo'); }
        await MR.meteo.svuotaMemoria();
      } catch (er) { /* si va avanti */ }
      $('svuota').disabled = true;
      $('svuota').textContent = 'Fatto: memoria svuotata';
      mostraMemoria();
    });
  }

  function infoAggiornamento(luoghi) {
    const ore = luoghi.map(l => meteo.get(l)).filter(Boolean);
    if (!ore.length) return '';
    const piuVecchio = Math.min(...ore.map(m => m.ora));
    const t = new Date(piuVecchio).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    return (ore.some(m => m.vecchio) ? 'Ultimi dati disponibili delle ' : 'Aggiornato alle ') + t + '.';
  }

  function legenda() {
    const box = $('legenda');
    if (!box) return;
    const intorno = stato.livello === 'regione' ? '<p class="nota">I colori sono quelli delle regioni intorno (dal loro capoluogo).</p>' : '';
    if (stato.colore === 'temperatura') {
      // barra a segmenti, dal freddo (sinistra) al caldo (destra), con i confini ogni 5 °C sotto
      const n = SCALA_TEMP.length, nomi = MR.temperatura.NOMI || [];
      box.innerHTML = intorno + '<div class="leg-temp" role="img" aria-label="Scala della temperatura in °C, fasce di 5 gradi da sotto -15 a oltre +30">' +
        '<div class="leg-testa"><span>Temperatura</span><b>°C</b><span class="spazio"></span><span class="leg-vuota"><i></i>dati in arrivo</span></div>' +
        '<div class="leg-barra">' + SCALA_TEMP.map(([v, c], i) => '<span style="background:' + c + '" title="' + esc(nomi[i] || '') + '"></span>').join('') + '</div>' +
        '<div class="leg-tacche">' + SCALA_TEMP.slice(1).map(([v], i) => {
          const k = i + 1;
          // sugli schermi molto stretti restano visibili solo -10, 0, +10, +20, +30 (classe "rada" per le altre)
          return '<span class="' + (v % 10 !== 0 ? 'rada' : '') + (v === 0 ? ' zero' : '') + '" style="left:' + (k / n * 100).toFixed(3) + '%">' +
            (v > 0 ? '+' : '') + v + '°' + (k === n - 1 ? '<small>+</small>' : '') + '</span>';
        }).join('') + '</div></div>';
      return;
    }
    let voci;
    if (stato.colore === 'pioggia' && stato.rel < 0) voci = SCALA_MM.map(([v, c]) => [c, v === 0 ? 'meno di 1 mm' : 'da ' + v + ' mm']);
    else if (stato.colore === 'pioggia') voci = SCALA_PIOGGIA.map(([v, c]) => [c, 'probabilità da ' + v + '%']);
    else voci = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(v => [COLORI_VOTO[v], v + (v === 10 ? ' · bello' : v === 5 ? ' · variabile' : v === 1 ? ' · brutto' : '')]);
    box.innerHTML = (stato.livello === 'regione' ? '<p class="nota">I colori sono quelli delle regioni intorno (dal loro capoluogo).</p>' : '') +
      '<div class="voci">' + voci.map(([c, t]) => '<span><i style="background:' + c + '"></i>' + esc(t) + '</span>').join('') +
      '<span><i class="vuota"></i>dati in arrivo</span></div>' +
      (stato.colore === 'voto' ? '<p class="nota">Voto bel tempo da 1 a 10: parte da 10 e scende con nuvole, pioggia e nebbia tra le 8 e le 20.</p>' : '');
  }

  // ------------------------------------------------ barra in alto
  function briciole() {
    const b = $('briciole');
    const parti = [['Mondo', apriMondo]];
    if (stato.livello !== 'mondo') parti.push([nomePaese(stato.paese), () => apriPaese(stato.paese)]);
    if (stato.livello === 'regione') parti.push([stato.regione, null]);
    b.innerHTML = '';
    parti.forEach(([t, f], i) => {
      if (i) { const s = document.createElement('span'); s.textContent = '›'; s.setAttribute('aria-hidden', 'true'); b.appendChild(s); }
      if (f && i < parti.length - 1) {
        const a = document.createElement('button'); a.type = 'button'; a.className = 'link'; a.textContent = t; a.addEventListener('click', f); b.appendChild(a);
      } else { const s = document.createElement('strong'); s.textContent = t; b.appendChild(s); }
    });
    b.scrollLeft = b.scrollWidth; // sul telefono il percorso è stretto: si vede sempre l'ultimo pezzo (dove sei)
    $('indietro').disabled = stato.livello === 'mondo';
  }
  function indietro() {
    if (stato.livello === 'regione') apriPaese(stato.paese);
    else if (stato.livello === 'paese') apriMondo();
  }
  // il contatore delle chiamate sta nel pannello Info; in alto compare solo se si è oltre metà della quota del giorno
  function aggiornaContatore() {
    const c = MR.meteo.contatore();
    const box = $('contatore');
    box.hidden = c.giorno < 5000;
    box.innerHTML = '<span>Chiamate oggi</span><strong>' + Math.round(c.giorno).toLocaleString('it-IT') + ' <small>/ 10.000</small></strong>';
    box.title = 'Quota del servizio meteo: apri Info per i dettagli';
  }
  let timerAvviso;
  function avviso(testo, informativo) {
    const a = $('avviso');
    a.textContent = testo || '';
    a.className = testo ? (informativo ? 'info' : 'errore') : '';
    clearTimeout(timerAvviso);
    if (testo && informativo) timerAvviso = setTimeout(() => { if (a.className === 'info') { a.textContent = ''; a.className = ''; } }, 8000);
  }

  document.addEventListener('DOMContentLoaded', avvia);
})();
