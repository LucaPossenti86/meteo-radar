// Mappa, livelli (mondo → paese → regione), linea del tempo, clic.
window.MR = window.MR || {};

(function () {
  const IMPORTANZA = { X: 0, R: 1, P: 2, G: 2.5, M: 3, C: 4, K: 5, S: 6 };
  const TIPI = { R: 'capoluogo di regione', P: 'capoluogo di provincia', M: 'meta', C: 'città', K: 'cima', S: 'passo', G: 'località', X: 'punto scelto' };
  const COLORI_VOTO = { 5: '#F59E0B', 4: '#FCD34D', 3: '#E2E8F0', 2: '#93C5FD', 1: '#3B82F6' };
  const SCALA_TEMP = [[-10, '#1E3A8A'], [-5, '#3B82F6'], [0, '#93C5FD'], [5, '#E0F2FE'], [10, '#FEF3C7'], [15, '#FCD34D'], [20, '#F59E0B'], [25, '#EA580C'], [30, '#B91C1C']];
  const SCALA_PIOGGIA = [[0, '#F8FAFC'], [30, '#BFDBFE'], [60, '#60A5FA'], [90, '#1D4ED8']];
  const SCALA_MM = [[0, '#F8FAFC'], [1, '#BFDBFE'], [5, '#60A5FA'], [15, '#1D4ED8']]; // giorni passati: mm caduti
  const GIORNI_SETT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const ULTIMO_DETTAGLIATO = 2; // dopodomani: oltre, solo valori giornalieri

  const stato = { livello: 'paese', paese: 'IT', regione: null, rel: 1, fascia: -1, colore: 'voto', luogo: null, confronto: false };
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

  // ------------------------------------------------ avvio
  function avvia() {
    mappa = L.map('mappa', { zoomControl: true, minZoom: 2, worldCopyJump: true, attributionControl: true, zoomSnap: 0.25 });
    // Sfondo OpenStreetMap, reso grigio e chiaro (CARTO dal 2026 chiede una chiave)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 14, className: 'sfondo',
    }).addTo(mappa);
    stratoSegni = L.layerGroup().addTo(mappa);
    stratoEvidenza = L.layerGroup().addTo(mappa);
    // tocco lungo (telefono) o tasto destro (PC): scegli un punto qualsiasi
    mappa.on('contextmenu', e => { if (stato.livello !== 'mondo') MR.preferiti.puntoScelto(mappa, e.latlng, paeseDi(e.latlng.lat, e.latlng.lng)); });
    // se il riquadro della mappa cambia misura (telefono, pannello), la mappa se ne accorge
    if (window.ResizeObserver) new ResizeObserver(() => mappa.invalidateSize()).observe($('mappa'));
    disegnaMondo();
    costruisciLineaDelTempo();
    $('colore').addEventListener('change', e => { stato.colore = e.target.value; ridisegna(); });
    $('indietro').addEventListener('click', indietro);
    mappa.on('zoomend moveend', () => { if (stato.livello === 'regione') mostraSegniRegione(); });
    document.addEventListener('mr-contatore', aggiornaContatore);
    document.addEventListener('mr-stato', e => avviso(e.detail, true));
    // la scheda ha calcolato la media di tutti i modelli: la mappa mostra la stessa
    document.addEventListener('mr-scheda', e => {
      meteo.set(e.detail.luogo, e.detail.v);
      coloraRegioni();
      if (stato.livello === 'regione') disegnaSegni(ultimiVisibili);
      else if (stato.livello === 'paese') disegnaSegni(capoluoghi(), true);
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

  function caricaScript(src) {
    return new Promise((ok, ko) => {
      if (document.querySelector('script[src="' + src + '"]')) return ok();
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Non trovo ' + src));
      document.head.appendChild(s);
    });
  }

  // ------------------------------------------------ livello 1: mondo
  function disegnaMondo() {
    stratoMondo = L.geoJSON(MR.paesi, {
      style: f => f.properties.pronto
        ? { color: '#1D4ED8', weight: 1, fillColor: '#DBEAFE', fillOpacity: 0.5 }
        : { color: '#94A3B8', weight: 0.6, fillColor: '#E2E8F0', fillOpacity: 0.6 },
      onEachFeature: (f, l) => {
        l.bindTooltip(esc(f.properties.nome) + (f.properties.pronto ? '' : ' · in arrivo'), { sticky: true });
        if (f.properties.pronto) l.on('click', () => apriPaese(f.properties.iso));
      },
    });
  }

  function apriMondo() {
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
    await caricaScript('dati/regioni/' + iso + '.js?v=19');
    await caricaScript('dati/luoghi/' + iso + '.js?v=19');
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
    mappa.invalidateSize();
    mappa.fitBounds(limitiPaese(iso), { padding: [10, 10] });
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
      style: () => ({ color: '#3B82F6', weight: 1.2, fillColor: '#BFDBFE', fillOpacity: 0.5 }),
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

  // ------------------------------------------------ livello 3: regione
  function apriRegione(nome) {
    stato.livello = 'regione'; stato.regione = nome; stato.luogo = null; stato.confronto = false;
    const l = stratiRegione[nome];
    briciole();
    mappa.invalidateSize();
    mappa.fitBounds(l.getBounds(), { padding: [20, 20] });
    ridisegna();
    // mostraSegniRegione parte da solo a fine zoom; se la vista non cambia lo chiamo io
    setTimeout(mostraSegniRegione, 350);
  }

  function luoghiRegione() {
    return MR.luoghi[stato.paese].filter(l => l.r === stato.regione).concat(MR.preferiti.extraInRegione(stato.regione, stato.paese))
      .sort((a, b) => IMPORTANZA[a.t] - IMPORTANZA[b.t]);
  }

  // Scritte sovrapposte: si nascondono le meno importanti finché non ingrandisci.
  function visibiliSenzaSovrapposizioni(luoghi) {
    const scatole = [], visibili = [];
    const vista = mappa.getBounds().pad(0.05);
    for (const l of luoghi) {
      if (!vista.contains([l.la, l.lo])) continue;
      const p = mappa.latLngToContainerPoint([l.la, l.lo]);
      const b = { x1: p.x - 4, y1: p.y - 14, x2: p.x + larghezzaSegno(l), y2: p.y + 14 };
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
    if (stato.livello === 'paese') { disegnaSegni(capoluoghi(), true); if (stato.confronto) { /* resta */ } else if (stato.luogo) pannelloLuogo(stato.luogo); else pannelloPaese(); }
    else if (stato.livello === 'regione') { disegnaSegni(ultimiVisibili); if (stato.confronto) { /* resta il confronto */ } else if (stato.luogo) pannelloLuogo(stato.luogo); else pannelloRegione(); }
    legenda();
  }

  function coloraRegioni() {
    if (!stratoRegioni) return;
    const cap = {};
    capoluoghi().forEach(c => { cap[c.r] = c; });
    stratoRegioni.eachLayer(l => {
      const nome = l.feature.properties.nome;
      const s = cap[nome] && fasciaDi(cap[nome]);
      const scelta = stato.livello === 'regione' && nome === stato.regione;
      let fill = '#F8FAFC';
      if (s) fill = colorePer(s);
      if (stato.livello === 'regione') {
        l.setStyle({ color: scelta ? '#0F172A' : '#94A3B8', weight: scelta ? 2 : 0.8, fillColor: scelta ? '#FFFFFF' : fill, fillOpacity: scelta ? 0.25 : 0.35 });
      } else {
        l.setStyle({ color: '#64748B', weight: 1, fillColor: fill, fillOpacity: 0.7 });
      }
      const testo = '<strong>' + esc(nome) + '</strong>' + (s ? '<br>' + esc(cap[nome].n) + ': ' + MR.simboli.nomi[s.simbolo] + ', ' + gradi(tempMostrata(s)) : '');
      l.bindTooltip(testo, { sticky: true });
    });
  }

  function colorePer(s) {
    if (stato.colore === 'temperatura') return scala(SCALA_TEMP, tempMostrata(s));
    if (stato.colore === 'pioggia') return stato.rel < 0 ? scala(SCALA_MM, s.mm) : scala(SCALA_PIOGGIA, s.prob);
    return COLORI_VOTO[s.voto] || '#F8FAFC';
  }
  function scala(stops, v) {
    if (v === null || v === undefined) return '#F8FAFC';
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
      const html = '<div class="segno' + (l.e ? ' esposto' : '') + (m && m.vecchio ? ' vecchio' : '') + '">' +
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
  }

  // ------------------------------------------------ pannello laterale
  function etichettaMostrata() {
    const g = $('giorni').querySelector('[aria-pressed="true"]');
    const f = stato.fascia < 0 || stato.rel > ULTIMO_DETTAGLIATO ? 'giornata intera' : MR.previsione.FASCE[stato.fascia].nome.toLowerCase();
    return (g ? g.textContent : '') + ' · ' + f;
  }
  function fonteGiorno() {
    return stato.rel < 0 ? 'Giorni passati: ricostruzione del servizio previsioni (la pioggia è calcolata, non misurata).'
      : 'Media per famiglie di modelli (' + MR.meteo.MODELLI_MAPPA.length + ' famiglie).';
  }
  function pannelloMondo() {
    pannelloNormale();
    const pronti = MR.paesi.features.filter(f => f.properties.pronto).map(f => f.properties.nome).sort((a, b) => a.localeCompare(b, 'it'));
    $('pannello').innerHTML = '<h2>Mondo</h2><p>Clicca un paese colorato in blu per aprirlo. Pronti: ' + esc(pronti.join(', ')) + '.</p>' +
      '<p class="nota">Gli altri paesi si possono già cercare con la ricerca in alto, o scegliendo un punto sulla mappa con il tasto destro (tocco lungo sul telefono).</p>';
  }
  function pannelloPaese() {
    pannelloNormale();
    const righe = capoluoghi().map(c => ({ c, s: fasciaDi(c) })).filter(x => x.s)
      .sort((a, b) => (b.s.voto - a.s.voto) || (tempMostrata(b.s) - tempMostrata(a.s)));
    $('pannello').innerHTML = '<h2>' + esc(nomePaese(stato.paese)) + ' · ' + esc(etichettaMostrata()) + '</h2>' +
      '<p class="nota">Simbolo e temperatura ' + (stato.fascia < 0 ? 'massima' : 'media') + ' del capoluogo. Clicca una regione per vedere città e mete.</p>' +
      '<div id="legenda"></div>' +
      '<h3>Dove farà più bello</h3><ol class="classifica">' +
      righe.map(x => '<li><button type="button" data-r="' + esc(x.c.r) + '">' + MR.simboli.svg(x.s.simbolo, x.s.notte, 18) +
        '<span>' + esc(x.c.r) + '</span><span class="dx">' + gradi(tempMostrata(x.s)) + ' · ' + x.s.voto + '/5</span></button></li>').join('') +
      '</ol><p class="nota">' + esc(fonteGiorno()) + ' ' + infoAggiornamento(capoluoghi()) + '</p>';
    $('pannello').querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => apriRegione(b.dataset.r)));
    legenda();
  }
  function pannelloRegione(nascosti) {
    pannelloNormale();
    const tutti = luoghiRegione();
    const righe = ultimiVisibili.map(l => ({ l, s: fasciaDi(l) })).filter(x => x.s)
      .sort((a, b) => tempMostrata(b.s) - tempMostrata(a.s));
    const n = nascosti !== undefined ? nascosti : tutti.length - ultimiVisibili.length;
    $('pannello').innerHTML = '<h2>' + esc(stato.regione) + ' · ' + esc(etichettaMostrata()) + '</h2>' +
      '<p class="nota">' + ultimiVisibili.length + ' luoghi sulla mappa' + (n > 0 ? ', ' + n + ' nascosti: ingrandisci per vederli' : '') + '. Clicca un luogo per i dettagli.</p>' +
      '<div id="legenda"></div>' +
      '<ul class="elenco">' + righe.map(x => '<li><button type="button" data-i="' + tutti.indexOf(x.l) + '">' +
        MR.simboli.svg(x.s.simbolo, x.s.notte, 18) + '<span>' + esc(x.l.n) + '</span><span class="dx">' +
        (x.l.q !== undefined ? x.l.q + ' m · ' : '') + gradi(tempMostrata(x.s)) + '</span></button></li>').join('') + '</ul>' +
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
    else if (!reg) { stato.livello = 'paese'; stato.regione = null; briciole(); mappa.setView([l.la, l.lo], 9); }
    stato.luogo = l;
    evidenzia(l);
    pannelloLuogo(l);
  }
  function evidenzia(l) {
    stratoEvidenza.clearLayers();
    L.circleMarker([l.la, l.lo], { radius: 16, color: '#1D4ED8', weight: 3, fill: false, interactive: false }).addTo(stratoEvidenza);
  }

  function apriGestione() {
    if (stato.livello === 'mondo') return;
    stato.confronto = true; stato.luogo = null;
    if (MR.scheda.aperta()) MR.scheda.chiudi();
    MR.preferiti.gestisci({ chiudi: () => { stato.confronto = false; ridisegna(); if (stato.livello === 'regione' && !stato.luogo) pannelloRegione(); } });
  }

  // ------------------------------------------------ confronto tra località
  function contaConfronto() {
    const n = MR.confronto.leggi().length;
    $('confronto-apri').textContent = 'Confronto' + (n ? ' (' + n + ')' : '');
  }
  function apriConfronto() {
    if (stato.livello === 'mondo') return;
    stato.confronto = true; stato.luogo = null;
    if (MR.scheda.aperta()) MR.scheda.chiudi();
    MR.confronto.mostra({
      paese: stato.paese,
      apriLuogo: l => apriLuogo(l),
      chiudi: () => { stato.confronto = false; ridisegna(); if (stato.livello === 'regione' && !stato.luogo) pannelloRegione(); },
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
    let voci;
    if (stato.colore === 'temperatura') voci = SCALA_TEMP.map(([v, c]) => [c, 'da ' + v + '°']);
    else if (stato.colore === 'pioggia' && stato.rel < 0) voci = SCALA_MM.map(([v, c]) => [c, v === 0 ? 'meno di 1 mm' : 'da ' + v + ' mm']);
    else if (stato.colore === 'pioggia') voci = SCALA_PIOGGIA.map(([v, c]) => [c, 'probabilità da ' + v + '%']);
    else voci = [5, 4, 3, 2, 1].map(v => [COLORI_VOTO[v], v + (v === 5 ? ' · bello' : v === 3 ? ' · variabile' : v === 1 ? ' · brutto' : '')]);
    box.innerHTML = '<div class="voci">' + voci.map(([c, t]) => '<span><i style="background:' + c + '"></i>' + esc(t) + '</span>').join('') + '</div>' +
      (stato.colore === 'voto' ? '<p class="nota">Voto bel tempo: parte da 5 e scende con nuvole, pioggia e nebbia tra le 8 e le 20.</p>' : '');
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
    $('indietro').disabled = stato.livello === 'mondo';
  }
  function indietro() {
    if (stato.livello === 'regione') apriPaese(stato.paese);
    else if (stato.livello === 'paese') apriMondo();
  }
  function aggiornaContatore() {
    const c = MR.meteo.contatore(), L_ = MR.meteo.LIMITI;
    $('contatore').innerHTML = '<span>Chiamate ultime 24 ore</span><strong>' + Math.round(c.giorno) + ' <small>/ 10.000</small></strong>';
    $('contatore').title = 'Ultimo minuto: ' + Math.round(c.minuto) + ' (freno a ' + L_.minuto + ')\nUltima ora: ' + Math.round(c.ora) + ' (freno a ' + L_.ora + ')\nUltime 24 ore: ' + Math.round(c.giorno) + ' (freno a ' + L_.giorno + ')';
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
