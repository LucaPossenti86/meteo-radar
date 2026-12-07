// Stazioni vere vicine al posto. Servono a confrontare i giorni passati "ricostruiti" con quello che è stato
// misurato davvero e a correggere la temperatura (js/correzione.js).
// Reti:
//  M  aeroporti e stazioni dell'Aeronautica Militare (METAR, archivio IEM). Italia: dati/stazioni.js;
//     altri paesi: elenco preso da IEM la prima volta che serve e ricordato per 30 giorni
//  S  Provincia di Bolzano (Open Data Hub), dati/stazioni.js
//  T  Meteotrentino, P  Arpa Piemonte: dati/stazioni_vicine.js; le misure le raccoglie ogni mattina
//     .github/raccolta/raccogli.py in dati/ore/ (le fonti danno solo pochi giorni o non danno il permesso CORS).
//     Arpa Piemonte: ore e minima e massima vere del giorno
//  C  MeteoSvizzera: dati/stazioni_vicine.js; ore raccolte come sopra (raccolta sospesa, rete spenta)
//  A  GeoSphere Austria: dati/stazioni_vicine.js; misure lette direttamente (rete spenta)
//  V  Centro Funzionale Valle d'Aosta: dati/stazioni_vicine.js; minima e massima del giorno dal bollettino PDF,
//     raccolte come sopra. Corregge solo i posti con la stazione proprio nel posto (entro 1 km e 150 m)
// L'errore dei modelli si impara nel punto e alla quota della stazione (js/correzione.js).
window.MR = window.MR || {};

MR.osservazioni = (function () {
  // stazioni da mostrare nel pannello "Stazione vicina" (misure vere accanto ai giorni ricostruiti)
  const DISTANZA_MAX_KM = 25, DISLIVELLO_MAX = 300;
  // Stazioni che correggono la previsione: solo nel posto o appena accanto, alla stessa quota.
  // Prova del 6/12/2026 (PIANO_v2.md, Appendice B punto 17: 282 coppie di stazioni, 4 reti, autunno, inverno, estate):
  // entro 3 km e 150 m una stazione pareggia o batte di poco il ripiego dei "giorni passati"; più lontana, o con più
  // dislivello, la minima peggiora in media di 0,25° e la massima resta uguale. La stazione nel posto stesso invece aiuta
  // molto (minima 0,31° meglio, massima 0,17°).
  const CORREZIONE_MAX_KM = 3, CORREZIONE_DISLIVELLO_MAX = 150;
  const VALIDITA_MS = 3 * 3600 * 1000;

  // Reti usate. Ognuna si accende solo dopo una prova come quella del 6/12/2026 (PIANO_v2.md, Appendice B punto 16):
  // simulare l'app giorno per giorno e vedere se battono il ripiego dei "giorni passati".
  // Meteotrentino: spenta finché la raccolta non ha almeno 31 giorni e la prova non è fatta.
  // MeteoSvizzera e GeoSphere Austria: spente, nella prova non battono il ripiego per i posti italiani.
  // Arpa Piemonte: accesa per minima e massima del giorno (l'ora per ora aspetta la prova, vedi correzione.js).
  // Valle d'Aosta: accesa per minima e massima del giorno, solo per i posti con la stazione proprio nel posto (entro
  // 1 km: correzioneKm). Nella prova (Appendice B punto 17) la stazione nel posto aiuta: minima 1,40° contro 1,66°,
  // massima 1,45° contro 1,53°. Una stazione valdostana a 1-3 km invece peggiora la minima (+0,28°, 4 casi; Quart con
  // Saint-Christophe a 1,3 km: 1,98° contro 1,40°), e in montagna la minima non passa da una stazione all'altra
  // nemmeno a 1-3 km (Fase 4 punti 128 e 129).
  // Una rete con correzione: false si mostra nel pannello "Stazione vicina" ma non corregge.
  // correzioneKm: distanza massima più stretta dei 3 km per le stazioni di quella rete.
  const FONTI = {
    M: { nome: 'aeroporto', attiva: true },
    S: { nome: 'Provincia di Bolzano', attiva: true },
    T: { nome: 'Meteotrentino', attiva: false },
    C: { nome: 'MeteoSvizzera', attiva: false },
    A: { nome: 'GeoSphere Austria', attiva: false },
    P: { nome: 'Arpa Piemonte', attiva: true },
    V: { nome: 'Centro Funzionale Valle d\'Aosta', attiva: true, correzioneKm: 1 },
  };
  // METAR che non sono aeroporti: stazioni dell'Aeronautica Militare su una cima o un rilievo
  const NON_AEROPORTI = new Set(['LIBQ', 'LIMK', 'LIQO', 'LIRT', 'LIRX', 'LIVC', 'LIVP']);
  // s: stazione {f, c} o riferimento {fonte, codice}. Es. "aeroporto, METAR LIPB", "MeteoSvizzera".
  function descrivi(s) {
    const f = s.f || s.fonte, c = s.c || s.codice;
    if (f === 'M') return (NON_AEROPORTI.has(c) ? 'stazione dell\'Aeronautica Militare' : 'aeroporto') + ', METAR ' + c;
    return (FONTI[f] || { nome: 'stazione' }).nome;
  }

  function distanzaKm(a, b) {
    const r = Math.PI / 180;
    const x = (b.lo - a.lo) * r * Math.cos((a.la + b.la) / 2 * r), y = (b.la - a.la) * r;
    return Math.sqrt(x * x + y * y) * 6371;
  }

  const estere = {}; // iso -> elenco aeroporti
  const inCarico = {};
  const VALIDITA_RETE_MS = 30 * 86400000;
  // carica (una volta) gli aeroporti attivi di un paese; non fallisce mai: senza rete, elenco vuoto
  function preparaPaese(iso) {
    if (!iso || iso === 'IT') return Promise.resolve();
    if (!inCarico[iso]) {
      inCarico[iso] = (async () => {
        const chiave = 'rete1:' + iso;
        let m = await MR.meteo.leggiMemoria(chiave);
        if (!m || Date.now() - m.ora > VALIDITA_RETE_MS) {
          const r = await fetch('https://mesonet.agron.iastate.edu/geojson/network/' + iso + '__ASOS.geojson');
          if (!r.ok) throw new Error('IEM ' + r.status);
          const j = await r.json();
          const v = (j.features || []).filter(f => f.properties.online && !f.properties.archive_end && f.geometry).map(f => ({
            c: f.properties.sid, n: f.properties.sname, la: f.geometry.coordinates[1], lo: f.geometry.coordinates[0],
            q: typeof f.properties.elevation === 'number' ? Math.round(f.properties.elevation) : undefined,
            f: 'M', net: iso + '__ASOS', tz: f.properties.tzname || 'UTC',
          }));
          m = { ora: Date.now(), v };
          MR.meteo.scriviMemoria(chiave, m);
        }
        estere[iso] = m.v;
      })().catch(() => { estere[iso] = []; delete inCarico[iso]; });
    }
    return inCarico[iso];
  }

  // Paesi confinanti (solo quelli pronti nella pagina). Un posto vicino al confine deve vedere anche gli aeroporti
  // dell'altro paese, anche se quel paese non è mai stato aperto sulla mappa (prima dipendeva da questo).
  const CONFINANTI = { IT: ['FR', 'CH', 'AT', 'SI'], FR: ['IT', 'CH', 'DE', 'ES'], CH: ['IT', 'FR', 'DE', 'AT'], AT: ['IT', 'CH', 'DE', 'SI'],
    SI: ['IT', 'AT', 'HR'], DE: ['FR', 'CH', 'AT'], ES: ['FR'], HR: ['SI'] };
  // I contorni dei paesi della pagina sono molto semplificati (Natural Earth 1:110 milioni, sbagliano anche di 20 km):
  // si caricano gli aeroporti dei paesi a meno di 60 km dal contorno; poi conta la distanza vera dalla stazione (25 km).
  const MARGINE_CONFINE_KM = 60;
  function kmDaPaese(p, iso) {
    const f = ((MR.paesi || {}).features || []).find(x => x.properties.iso === iso);
    if (!f) return Infinity;
    const poligoni = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    const k = Math.cos(p.la * Math.PI / 180) * 111.195;
    let dentro = false, min = Infinity;
    for (const pol of poligoni) for (const anello of pol) {
      for (let i = 0, j = anello.length - 1; i < anello.length; j = i++) {
        const [x1, y1] = anello[j], [x2, y2] = anello[i];
        if ((y1 > p.la) !== (y2 > p.la) && p.lo < (x2 - x1) * (p.la - y1) / (y2 - y1) + x1) dentro = !dentro;
        const ax = (x1 - p.lo) * k, ay = (y1 - p.la) * 111.195, dx = (x2 - x1) * k, dy = (y2 - y1) * 111.195;
        const L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
        min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
      }
    }
    return dentro ? 0 : min;
  }
  // il paese del posto e, se il posto è vicino al confine, i paesi confinanti
  function prepara(iso, luogo) {
    const lista = [iso];
    if (luogo && typeof luogo.la === 'number') {
      for (const v of CONFINANTI[iso] || []) if (kmDaPaese(luogo, v) <= MARGINE_CONFINE_KM) lista.push(v);
    }
    return Promise.all(lista.map(preparaPaese));
  }

  // Le stazioni adatte, dalla migliore: entro 25 km e, se la quota del posto si conosce, entro 300 m di dislivello.
  // Una stazione con x (es. dall'altra parte della cresta delle Alpi) non si usa per i posti italiani.
  function vicine(luogo, quota) {
    const tutte = (MR.stazioni || []).concat(MR.stazioniVicine || [], ...Object.values(estere));
    const out = [];
    for (const s of tutte) {
      if (!(FONTI[s.f] || {}).attiva || (s.x && (luogo.paese || 'IT') === 'IT')) continue;
      const d = distanzaKm(luogo, s);
      if (d > DISTANZA_MAX_KM) continue;
      if (typeof quota === 'number' && typeof s.q === 'number' && Math.abs(s.q - quota) > DISLIVELLO_MAX) continue;
      // conta la distanza, ma anche la differenza di quota (100 m pesano come 2 km)
      const punteggio = d + (typeof quota === 'number' && typeof s.q === 'number' ? Math.abs(s.q - quota) / 50 : 0);
      out.push(Object.assign({ km: d, punteggio }, s));
    }
    return out.sort((a, b) => a.punteggio - b.punteggio);
  }
  // La stazione più vicina con quota simile (se la quota del posto si conosce).
  function vicina(luogo, quota) { return vicine(luogo, quota)[0] || null; }
  // La stazione s (con s.km) può correggere la previsione di un posto a questa quota? Solo entro 3 km e 150 m di
  // dislivello, e solo se la quota del posto e della stazione si conoscono (nel dubbio, il ripiego dei giorni passati).
  // Le reti con correzione: false si mostrano soltanto; quelle con correzioneKm hanno un limite più stretto.
  function correggeCon(s, quota) {
    return !!s && (FONTI[s.f] || {}).correzione !== false && s.km <= limiteKm(s) &&
      typeof quota === 'number' && typeof s.q === 'number' && Math.abs(s.q - quota) <= CORREZIONE_DISLIVELLO_MAX;
  }
  // Distanza massima perché la stazione s corregga: 3 km, o meno per le reti con correzioneKm.
  function limiteKm(s) { return Math.min(CORREZIONE_MAX_KM, (FONTI[s.f] || {}).correzioneKm ?? Infinity); }
  // La regola in parole: "entro 3 km e 150 m di dislivello; Centro Funzionale Valle d'Aosta: entro 1 km".
  function regola() {
    const strette = Object.values(FONTI).filter(f => f.attiva && f.correzione !== false && f.correzioneKm < CORREZIONE_MAX_KM)
      .map(f => '; ' + f.nome + ': entro ' + f.correzioneKm + ' km');
    return 'entro ' + CORREZIONE_MAX_KM + ' km e ' + CORREZIONE_DISLIVELLO_MAX + ' m di dislivello' + strette.join('');
  }
  // Le stazioni che possono correggere la previsione del posto, dalla migliore.
  function perCorrezione(luogo, quota) { return vicine(luogo, quota).filter(s => correggeCon(s, quota)); }

  const dataRoma = ms => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const fToC = f => (f === null || f === undefined) ? null : (f - 32) * 5 / 9;

  // IEM rallenta chi fa richieste ravvicinate: una alla volta, a 2 secondi di distanza.
  let codaIem = Promise.resolve();
  function richiestaIem(url, tipo) {
    const p = codaIem.then(() => fetch(url)).then(r => { if (!r.ok) throw new Error('IEM ' + r.status); return tipo === 'testo' ? r.text() : r.json(); });
    codaIem = p.catch(() => null).then(() => new Promise(ok => setTimeout(ok, 2000)));
    return p;
  }

  async function metar(s, giorni) {
    const mesi = [...new Set(giorni.map(d => d.slice(0, 7)))];
    const righe = [];
    for (const m of mesi) {
      const j = await richiestaIem('https://mesonet.agron.iastate.edu/api/1/daily.json?network=' + (s.net || 'IT__ASOS') + '&station=' +
        encodeURIComponent(s.c) + '&year=' + m.slice(0, 4) + '&month=' + (+m.slice(5, 7)));
      righe.push(...(j.data || []));
    }
    const out = {};
    for (const r of righe) {
      if (!giorni.includes(r.date)) continue;
      const mm = r.precip === null || r.precip === undefined || r.precip === '' ? null : parseFloat(r.precip) * 25.4;
      out[r.date] = { tmin: fToC(r.min_tmpf), tmax: fToC(r.max_tmpf), mm: Number.isFinite(mm) ? mm : null };
    }
    return out;
  }

  async function siag(s, giorni) {
    const da = giorni[0], a = new Date(Date.parse(giorni[giorni.length - 1]) + 86400000).toISOString().slice(0, 10);
    // temperatura ogni 10 minuti, pioggia ogni 5 (dipende dal dato): si chiede tutto e si conta per periodo
    const url = 'https://mobility.api.opendatahub.com/v2/flat/MeteoStation/air-temperature,precipitation/' + da + '/' + a +
      '?where=' + encodeURIComponent('scode.eq."' + s.c + '"') + '&limit=-1&select=tname,mvalue,mvalidtime,mperiod';
    const r = await fetch(url);
    if (!r.ok) throw new Error('Open Data Hub ' + r.status);
    const j = await r.json();
    const out = {};
    for (const x of j.data || []) {
      const d = dataRoma(Date.parse(x.mvalidtime.replace(' ', 'T').replace('+0000', 'Z')));
      if (!giorni.includes(d)) continue;
      const g = out[d] = out[d] || { T: [], P: {} };
      if (x.tname === 'air-temperature' && x.mperiod <= 600) g.T.push(x.mvalue);
      else if (x.tname === 'precipitation' && x.mperiod <= 600) {
        const p = g.P[x.mperiod] = g.P[x.mperiod] || { mm: 0, n: 0 };
        p.mm += x.mvalue; p.n++;
      }
    }
    for (const d of Object.keys(out)) {
      const g = out[d];
      // un giorno vale solo se le misure coprono quasi tutte le 24 ore
      const completo = Object.entries(g.P).find(([per, p]) => p.n * per >= 0.85 * 86400);
      out[d] = { tmin: g.T.length >= 100 ? Math.min(...g.T) : null, tmax: g.T.length >= 100 ? Math.max(...g.T) : null, mm: completo ? completo[1].mm : null };
    }
    return out;
  }

  // Meteotrentino, MeteoSvizzera, GeoSphere: minima e massima dalle temperature ora per ora (pioggia non letta).
  // Arpa Piemonte: minima e massima pubblicate da Arpa, se ci sono già (arrivano con 2-3 giorni di ritardo).
  // Valle d'Aosta: solo minima e massima del bollettino giornaliero.
  async function daOre(s, giorni) {
    const a = new Date(Date.parse(giorni[giorni.length - 1]) + 86400000).toISOString().slice(0, 10);
    const ore = await MR.correzione.orarie(s, giorni[0], a);
    const est = s.f === 'P' || s.f === 'V' ? await MR.correzione.estremiRaccolta(s, giorni[0], a) : {};
    const per = {};
    for (const [t, v] of Object.entries(ore)) (per[t.slice(0, 10)] = per[t.slice(0, 10)] || []).push(v);
    const out = {};
    for (const d of giorni) {
      const v = per[d] || [];
      out[d] = est[d] ? { tmin: est[d][0], tmax: est[d][1], mm: null }
        : { tmin: v.length >= 20 ? Math.min(...v) : null, tmax: v.length >= 20 ? Math.max(...v) : null, mm: null };
    }
    return out;
  }

  // giorni: date 'AAAA-MM-GG' già passate. Restituisce {stazione, giorni: {data: {tmin, tmax, mm}}} o null.
  async function misure(luogo, quota, giorni) {
    await prepara(luogo.paese, luogo);
    const s = vicina(luogo, quota);
    if (!s || !giorni.length) return null;
    const chiave = 'staz1:' + s.c + ':' + giorni.join(',');
    const m = await MR.meteo.leggiMemoria(chiave);
    if (m && Date.now() - m.ora < VALIDITA_MS) return m.v;
    const dati = s.f === 'M' ? await metar(s, giorni) : s.f === 'S' ? await siag(s, giorni) : await daOre(s, giorni);
    const v = { stazione: s, giorni: dati };
    MR.meteo.scriviMemoria(chiave, { ora: Date.now(), v });
    return v;
  }

  // reti accese, per i testi della scheda: "aeroporti, Provincia di Bolzano, MeteoSvizzera…"
  function retiAccese() {
    return Object.entries(FONTI).filter(([, f]) => f.attiva).map(([k, f]) => k === 'M' ? 'aeroporti e stazioni dell\'Aeronautica Militare' : f.nome).join(', ');
  }

  return { vicina, vicine, perCorrezione, correggeCon, limiteKm, regola, misure, distanzaKm, richiestaIem, prepara, descrivi,
    retiAccese, FONTI, CORREZIONE_MAX_KM, CORREZIONE_DISLIVELLO_MAX };
})();
