// Richieste a Open-Meteo: memoria (IndexedDB), contatore della quota, freno, errori.
window.MR = window.MR || {};

MR.meteo = (function () {
  const URL_PREVISIONI = 'https://api.open-meteo.com/v1/forecast';

  // Un modello per famiglia (fase 1: mappa leggera). Media per famiglie = media di questi.
  const MODELLI_MAPPA = [
    ['icon_seamless', 'ICON'], ['ecmwf_ifs025', 'ECMWF'], ['meteofrance_seamless', 'Météo-France'],
    ['knmi_seamless', 'HARMONIE'], ['gfs_seamless', 'GFS'], ['ukmo_seamless', 'UKMO'], ['gem_seamless', 'GEM'],
  ];
  // 5 dati: con 7 modelli costano 3,5 chiamate per punto (misurato il 5/12/2026).
  const DATI_MAPPA = ['temperature_2m', 'precipitation', 'cloud_cover', 'weather_code', 'precipitation_probability'];
  // Posti esposti (cime, passi): temperatura nell'aria libera dai livelli 850/700/600 hPa.
  const DATI_ESPOSTI = ['precipitation', 'cloud_cover', 'weather_code', 'precipitation_probability',
    'temperature_850hPa', 'temperature_700hPa', 'temperature_600hPa',
    'geopotential_height_850hPa', 'geopotential_height_700hPa', 'geopotential_height_600hPa'];

  // Vento della vista leggera (7/12/2026, decisione di Luca): una richiesta a parte con 2 modelli, 1 chiamata per punto.
  // Posti normali: vento a 10 m. Posti esposti: vento in quota a 850/700/600 hPa, portato alla quota del posto con le
  // quote standard dei livelli (circa 1.500, 3.000 e 4.200 m: stima, la scheda usa le quote vere), direzione a 700 hPa.
  // Raffiche solo nei posti normali: in quota i modelli non le danno, e quelle a 10 m del punto di griglia (prova del 7/12/2026)
  // erano più deboli del vento in quota, quindi fuorvianti: nei posti esposti rMax resta null. Confronto, preferiti e (dal 7/12/2026 sera) mappa.
  const MODELLI_VENTO = [['icon_seamless', 'ICON'], ['ecmwf_ifs025', 'ECMWF']];
  const MODELLI_VENTO_ESPOSTI = [['icon_seamless', 'ICON'], ['gfs_seamless', 'GFS']];
  const DATI_VENTO = ['wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m'];
  const DATI_VENTO_ESPOSTI = ['wind_speed_850hPa', 'wind_speed_700hPa', 'wind_speed_600hPa', 'wind_direction_700hPa'];
  const QUOTE_LIVELLI = { 850: 1500, 700: 3000, 600: 4200 };
  const GIORNI_PASSATI = 4, GIORNI_FUTURI = 8; // oggi + 7
  const VALIDITA_MS = 60 * 60 * 1000;           // le previsioni si tengono 60 minuti
  const MAX_PUNTI = 50;
  const LIMITI = { minuto: 400, ora: 4500, giorno: 9500 }; // sotto i limiti veri (600 / 5000 / 10000): il servizio conta un po' più di noi

  // ------------------------------------------------ contatore della quota
  const CHIAVE_SPESA = 'mr_spesa';
  function leggiSpesa() {
    try { return JSON.parse(localStorage.getItem(CHIAVE_SPESA) || '[]'); } catch (e) { return []; }
  }
  function salvaSpesa(lista) {
    const limite = Date.now() - 24 * 3600 * 1000;
    try { localStorage.setItem(CHIAVE_SPESA, JSON.stringify(lista.filter(x => x[0] > limite))); } catch (e) { /* pieno */ }
  }
  function spesaDa(ms) {
    const da = Date.now() - ms;
    return leggiSpesa().reduce((s, x) => s + (x[0] > da ? x[1] : 0), 0);
  }
  function contatore() {
    return { minuto: spesaDa(60e3), ora: spesaDa(3600e3), giorno: spesaDa(86400e3) };
  }
  function registra(costo) {
    const l = leggiSpesa(); l.push([Date.now(), costo]); salvaSpesa(l);
    document.dispatchEvent(new CustomEvent('mr-contatore'));
  }
  const attesa = ms => new Promise(r => setTimeout(r, ms));
  async function freno(stima) {
    const c = contatore();
    if (c.giorno + stima > LIMITI.giorno) throw new ErroreQuota('Quota del giorno quasi finita: riprova domani.');
    if (c.ora + stima > LIMITI.ora) throw new ErroreQuota("Quota dell'ora quasi finita: riprova tra qualche minuto.");
    let giri = 0;
    while (spesaDa(60e3) + stima > LIMITI.minuto && giri++ < 70) {
      document.dispatchEvent(new CustomEvent('mr-stato', { detail: 'Rallento le richieste per non superare la quota…' }));
      await attesa(1000);
    }
  }
  class ErroreQuota extends Error {}

  // ------------------------------------------------ memoria (IndexedDB)
  let dbPromessa = null;
  function db() {
    if (!dbPromessa) {
      dbPromessa = new Promise((ok, ko) => {
        const r = indexedDB.open('meteo-radar', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('dati');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      }).catch(() => null);
    }
    return dbPromessa;
  }
  async function leggiMemoria(chiave) {
    const d = await db(); if (!d) return null;
    return new Promise(ok => {
      const r = d.transaction('dati').objectStore('dati').get(chiave);
      r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null);
    });
  }
  async function scriviMemoria(chiave, valore) {
    const d = await db(); if (!d) return;
    try {
      const tx = d.transaction('dati', 'readwrite');
      tx.onerror = e => { e.preventDefault(); }; // memoria piena: si va avanti senza salvare
      tx.objectStore('dati').put(valore, chiave);
    } catch (e) { /* memoria non disponibile */ }
  }

  // Svuota tutta la memoria dei dati meteo (dal pannello Info). I preferiti stanno altrove e restano.
  async function svuotaMemoria() {
    const d = await db(); if (!d) return;
    return new Promise(ok => {
      try {
        const tx = d.transaction('dati', 'readwrite');
        tx.objectStore('dati').clear();
        tx.oncomplete = tx.onerror = tx.onabort = () => ok();
      } catch (e) { ok(); }
    });
  }

  // Pulizia: si buttano i dati vecchi. Prima restavano per sempre (pagelle e stazioni: uno nuovo al giorno per posto).
  // Le previsioni si tengono 10 giorni, così senza rete si vede comunque l'ultimo dato.
  async function pulisciMemoria() {
    const d = await db(); if (!d) return;
    const adesso = Date.now(), GIORNO = 86400000;
    const tieni = (k, v) => {
      if (typeof k !== 'string' || k.startsWith('quota1:')) return true; // quote del terreno: non cambiano
      const ora = v && typeof v.ora === 'number' ? v.ora : null;
      if (ora === null) return true;
      const eta = adesso - ora;
      if (k.startsWith('rete1:')) return eta < 31 * GIORNO;
      if (/^(pagella\d+|staz1|valanghe1|ore1):/.test(k)) return eta < 2 * GIORNO;
      if (k.startsWith('ore2:')) return eta < 45 * GIORNO; // giorni della raccolta stazioni (servono gli ultimi 31)
      return eta < 10 * GIORNO;
    };
    return new Promise(ok => {
      try {
        const tx = d.transaction('dati', 'readwrite');
        const r = tx.objectStore('dati').openCursor();
        r.onsuccess = () => { const c = r.result; if (!c) return; if (!tieni(c.key, c.value)) c.delete(); c.continue(); };
        tx.oncomplete = tx.onerror = tx.onabort = () => ok();
      } catch (e) { ok(); }
    });
  }

  // ------------------------------------------------ richieste
  function chiave(p) { return 'mappa2:' + p.la + ',' + p.lo + ',' + (p.q ?? '') + (p.e ? ':e' : ''); }

  // Una richiesta qualsiasi a Open-Meteo (previsioni, ensemble, mare, quote): freno, contatore, errori.
  async function richiesta(url, parametri, stima, riprova) {
    await freno(stima);
    // il costo previsto si prenota subito, così le richieste che partono insieme si vedono a vicenda
    registra(stima);
    let risposta;
    try {
      risposta = await fetch(url + '?' + new URLSearchParams(parametri).toString());
    } catch (e) {
      registra(-stima);
      throw new Error('Il servizio meteo non risponde (rete assente?)');
    }
    const dichiarato = parseFloat(risposta.headers.get('x-ratelimit-cost'));
    if (Number.isFinite(dichiarato)) registra(dichiarato - stima);
    if (risposta.status === 429) {
      if (riprova !== false) {
        document.dispatchEvent(new CustomEvent('mr-stato', { detail: 'Il servizio chiede di rallentare: riprovo tra poco…' }));
        await attesa(25000);
        return richiesta(url, parametri, stima, false);
      }
      throw new ErroreQuota('Il servizio risponde "troppe richieste".');
    }
    const json = await risposta.json();
    if (!risposta.ok || json.error) throw new Error(json.reason || ('Errore ' + risposta.status));
    return json;
  }

  async function scaricaGruppo(punti, esposti) {
    const dati = esposti ? DATI_ESPOSTI : DATI_MAPPA;
    const modelli = MODELLI_MAPPA.map(m => m[0]);
    const q = {
      latitude: punti.map(p => p.la).join(','),
      longitude: punti.map(p => p.lo).join(','),
      hourly: dati.join(','), models: modelli.join(','),
      past_days: GIORNI_PASSATI, forecast_days: GIORNI_FUTURI, timezone: 'auto',
    };
    // la quota si passa solo se c'è per tutti (mai -9999)
    if (punti.every(p => typeof p.q === 'number')) q.elevation = punti.map(p => p.q).join(',');
    const stima = punti.length * Math.max(1, dati.length * modelli.length / 10);
    const json = await richiesta(URL_PREVISIONI, q, stima);
    return Array.isArray(json) ? json : [json];
  }

  // La scheda, quando ha calcolato la media di tutti i modelli, la lascia anche alla mappa:
  // così mappa e scheda mostrano lo stesso valore.
  function salvaPerMappa(p, r) {
    const v = { ora: Date.now(), r, completa: true };
    scriviMemoria(chiave(p), v);
    return v;
  }

  // Dati salvati tempo fa (senza rete): "oggi", "domani"… si ricontano dalla data di adesso,
  // nel fuso del posto, così un dato di ieri non viene mostrato come se fosse di oggi.
  function riallinea(r) {
    const oggi = new Date(Date.now() + (r.utcOffset || 0) * 1000).toISOString().slice(0, 10);
    const d0 = Date.parse(oggi);
    return Object.assign({}, r, { giorni: r.giorni.map(g => Object.assign({}, g, { rel: Math.round((Date.parse(g.data) - d0) / 86400000) })) });
  }

  // ------------------------------------------------ vento della vista leggera
  function chiaveVento(p) { return 'vento1:' + p.la + ',' + p.lo + ',' + (p.q ?? '') + (p.e ? ':e' : ''); }
  async function scaricaVento(punti, esposti) {
    const dati = esposti ? DATI_VENTO_ESPOSTI : DATI_VENTO;
    const modelli = (esposti ? MODELLI_VENTO_ESPOSTI : MODELLI_VENTO).map(m => m[0]);
    const q = {
      latitude: punti.map(p => p.la).join(','), longitude: punti.map(p => p.lo).join(','),
      hourly: dati.join(','), models: modelli.join(','), wind_speed_unit: 'kmh',
      past_days: GIORNI_PASSATI, forecast_days: GIORNI_FUTURI, timezone: 'auto',
    };
    const stima = punti.length * Math.max(1, dati.length * modelli.length / 10);
    const json = await richiesta(URL_PREVISIONI, q, stima);
    return Array.isArray(json) ? json : [json];
  }
  // Valore alla quota q tra i livelli standard (lineare; sopra e sotto si tiene il livello più vicino).
  function ventoAQuota(q, v850, v700, v600) {
    const p = [[QUOTE_LIVELLI[850], v850], [QUOTE_LIVELLI[700], v700], [QUOTE_LIVELLI[600], v600]].filter(x => x[1] !== null && x[1] !== undefined);
    if (!p.length) return null;
    if (q <= p[0][0]) return p[0][1];
    for (let i = 0; i < p.length - 1; i++) if (q <= p[i + 1][0]) return p[i][1] + (p[i + 1][1] - p[i][1]) * (q - p[i][0]) / (p[i + 1][0] - p[i][0]);
    return p[p.length - 1][1];
  }
  // Da una risposta oraria a un riassunto per giorno: {data: {vMax, rMax, dir, inQuota}}.
  // vMax = vento medio più forte e rMax = raffica più forte tra le 8 e le 20; dir = provenienza prevalente (media dei vettori).
  function riassumiVento(risposta, punto, esposti) {
    const h = risposta.hourly, n = h.time.length;
    const modelli = (esposti ? MODELLI_VENTO_ESPOSTI : MODELLI_VENTO).map(m => m[0]);
    const quota = typeof punto.q === 'number' ? punto.q : risposta.elevation;
    const col = (k, id) => h[k + '_' + id] || h[k] || null;
    const valido = x => x !== null && x !== undefined && !Number.isNaN(x);
    const ore = [];
    for (let i = 0; i < n; i++) {
      const V = [], R = [], D = [];
      for (const id of modelli) {
        const g = k => { const c = col(k, id); return c ? c[i] : null; };
        const v = esposti ? ventoAQuota(quota, g('wind_speed_850hPa'), g('wind_speed_700hPa'), g('wind_speed_600hPa')) : g('wind_speed_10m');
        const d = esposti ? g('wind_direction_700hPa') : g('wind_direction_10m');
        if (valido(v)) V.push(v);
        if (valido(g('wind_gusts_10m'))) R.push(g('wind_gusts_10m'));
        if (valido(d) && valido(v)) D.push([d, v]);
      }
      ore.push({ t: h.time[i], V: V.length ? V.reduce((a, b) => a + b, 0) / V.length : null, R: R.length ? R.reduce((a, b) => a + b, 0) / R.length : null, D });
    }
    const giorni = {};
    for (const o of ore) {
      const data = o.t.slice(0, 10), ora = +o.t.slice(11, 13);
      if (ora < 8 || ora >= 20) continue;
      const g = giorni[data] = giorni[data] || { vMax: null, rMax: null, x: 0, y: 0, inQuota: !!esposti };
      if (valido(o.V) && (g.vMax === null || o.V > g.vMax)) g.vMax = o.V;
      if (valido(o.R) && (g.rMax === null || o.R > g.rMax)) g.rMax = o.R;
      for (const [d, v] of o.D) { const r = d * Math.PI / 180; g.x += Math.sin(r) * v; g.y += Math.cos(r) * v; }
    }
    for (const g of Object.values(giorni)) {
      g.dir = (g.x || g.y) ? Math.round((Math.atan2(g.x, g.y) * 180 / Math.PI + 360) % 360) : null;
      delete g.x; delete g.y;
    }
    return giorni;
  }
  // Vento per giorno di molti punti, con memoria di 60 minuti. Restituisce Map punto -> {data: {...}} (o assente se non arrivato).
  async function ventoPerPunti(punti, avviso) {
    const risultati = new Map(), gruppi = {}, vecchi = new Map();
    for (const p of punti) {
      const m = await leggiMemoria(chiaveVento(p));
      if (m && Date.now() - m.ora < VALIDITA_MS) risultati.set(p, m.giorni);
      else { (gruppi[p.e ? 'e' : 'n'] = gruppi[p.e ? 'e' : 'n'] || []).push(p); if (m) vecchi.set(p, m.giorni); }
    }
    for (const k of Object.keys(gruppi)) {
      const lista = gruppi[k];
      for (let i = 0; i < lista.length; i += MAX_PUNTI) {
        const blocco = lista.slice(i, i + MAX_PUNTI);
        try {
          const risposte = await scaricaVento(blocco, k === 'e');
          blocco.forEach((p, j) => { const giorni = riassumiVento(risposte[j], p, k === 'e'); risultati.set(p, giorni); scriviMemoria(chiaveVento(p), { ora: Date.now(), giorni }); });
        } catch (e) {
          blocco.forEach(p => { if (vecchi.has(p)) risultati.set(p, vecchi.get(p)); });
          if (avviso) avviso('vento: ' + e.message);
        }
      }
    }
    return risultati;
  }
  // Aggiunge a ogni giorno del riassunto il campo vento ({vMax, rMax, dir, inQuota} oppure null). Non tocca l'oggetto in memoria.
  // Dal 7/12/2026 sera il voto della giornata (8–20) tiene conto anche del vento: vento massimo, raffiche (solo posti normali)
  // e percepita minima stimata dalla minima delle 8–20 col vento più forte (stima prudente: la vista leggera non ha la percepita).
  // Le fasce (mattina, pomeriggio…) restano senza vento: il riassunto del vento è per giorno.
  function conVento(v, giorni) {
    if (!v || !v.r) return v;
    const r = Object.assign({}, v.r, { giorni: v.r.giorni.map(g => {
      const vento = (giorni && giorni[g.data]) || null;
      const x = Object.assign({}, g, { vento });
      if (vento && g.giornata && g.giornata.vMax === undefined) {
        const s = Object.assign({}, g.giornata, { vMax: vento.vMax, rMax: vento.inQuota ? null : vento.rMax });
        const tmin = s.tminFascia ?? s.tmin;
        s.taMin = MR.previsione.ventoFreddo(tmin, vento.vMax);
        const vv = MR.previsione.valuta(s);
        s.voto = vv.voto; s.motivi = vv.motivi;
        x.giornata = s;
      }
      return x;
    }) });
    return Object.assign({}, v, { r });
  }

  // Restituisce per ogni punto il riassunto calcolato (MR.previsione.riassumi), usando la memoria.
  // Con opzioni.vento (confronto e preferiti) ogni giorno riceve anche il campo vento: costa 1 chiamata in più per punto.
  async function perPunti(punti, avviso, opzioni) {
    const risultati = new Map();
    const daScaricare = [];
    const vecchi = new Map();
    for (const p of punti) {
      const m = await leggiMemoria(chiave(p));
      if (m && Date.now() - m.ora < VALIDITA_MS) risultati.set(p, m);
      else { daScaricare.push(p); if (m) vecchi.set(p, m); }
    }
    // gruppi: esposti / normali, con o senza quota, massimo 50 punti
    const gruppi = {};
    for (const p of daScaricare) {
      const k = (p.e ? 'e' : 'n') + (typeof p.q === 'number' ? 'q' : 'x');
      (gruppi[k] = gruppi[k] || []).push(p);
    }
    for (const k of Object.keys(gruppi)) {
      const lista = gruppi[k];
      for (let i = 0; i < lista.length; i += MAX_PUNTI) {
        const blocco = lista.slice(i, i + MAX_PUNTI);
        try {
          const risposte = await scaricaGruppo(blocco, k[0] === 'e');
          blocco.forEach((p, j) => {
            const r = MR.previsione.riassumi(risposte[j], p, MODELLI_MAPPA);
            const v = { ora: Date.now(), r };
            risultati.set(p, v);
            scriviMemoria(chiave(p), v);
          });
        } catch (e) {
          // si mostrano gli ultimi dati con l'orario, se ci sono
          blocco.forEach(p => { if (vecchi.has(p)) { const m = vecchi.get(p); risultati.set(p, Object.assign({}, m, { vecchio: true, r: riallinea(m.r) })); } });
          if (avviso) avviso(e.message);
        }
      }
    }
    if (opzioni && opzioni.vento && risultati.size) {
      const vento = await ventoPerPunti([...risultati.keys()], avviso);
      for (const [p, v] of risultati) risultati.set(p, conVento(v, vento.get(p)));
    }
    return risultati;
  }

  return { perPunti, ventoPerPunti, riassumiVento, ventoAQuota, riallinea, contatore, richiesta, leggiMemoria, scriviMemoria, pulisciMemoria, svuotaMemoria, salvaPerMappa, ErroreQuota,
    LIMITI, MODELLI_MAPPA, MODELLI_VENTO, MODELLI_VENTO_ESPOSTI, DATI_VENTO, DATI_VENTO_ESPOSTI, GIORNI_PASSATI, GIORNI_FUTURI, VALIDITA_MS, URL_PREVISIONI };
})();
