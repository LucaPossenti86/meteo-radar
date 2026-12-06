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
      if (/^(pagella1|pagella2|pagella3|pagella4|pagella5|staz1|valanghe1|ore1):/.test(k)) return eta < 2 * GIORNO;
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
  function chiave(p) { return 'mappa1:' + p.la + ',' + p.lo + ',' + (p.q ?? '') + (p.e ? ':e' : ''); }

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

  // Restituisce per ogni punto il riassunto calcolato (MR.previsione.riassumi), usando la memoria.
  async function perPunti(punti, avviso) {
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
    return risultati;
  }

  return { perPunti, riallinea, contatore, richiesta, leggiMemoria, scriviMemoria, pulisciMemoria, svuotaMemoria, salvaPerMappa, ErroreQuota,
    LIMITI, MODELLI_MAPPA, GIORNI_PASSATI, GIORNI_FUTURI, VALIDITA_MS, URL_PREVISIONI };
})();
