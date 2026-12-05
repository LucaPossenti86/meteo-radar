// Stazioni vere vicine al posto: aeroporti (METAR, da IEM) e stazioni dell'Alto Adige (Open Data Hub).
// Italia: elenco preparato (dati/stazioni.js). Altri paesi: elenco degli aeroporti preso da IEM
// la prima volta che serve e ricordato per 30 giorni.
// Servono a confrontare i giorni passati "ricostruiti" con quello che è stato misurato davvero.
window.MR = window.MR || {};

MR.osservazioni = (function () {
  const DISTANZA_MAX_KM = 25, DISLIVELLO_MAX = 300;
  const VALIDITA_MS = 3 * 3600 * 1000;

  function distanzaKm(a, b) {
    const r = Math.PI / 180;
    const x = (b.lo - a.lo) * r * Math.cos((a.la + b.la) / 2 * r), y = (b.la - a.la) * r;
    return Math.sqrt(x * x + y * y) * 6371;
  }

  const estere = {}; // iso -> elenco stazioni
  const inCarico = {};
  const VALIDITA_RETE_MS = 30 * 86400000;
  // carica (una volta) gli aeroporti attivi di un paese; non fallisce mai: senza rete, elenco vuoto
  function prepara(iso) {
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

  // La stazione più vicina con quota simile (se la quota del posto si conosce).
  function vicina(luogo, quota) {
    const tutte = (MR.stazioni || []).concat(...Object.values(estere));
    let migliore = null;
    for (const s of tutte) {
      const d = distanzaKm(luogo, s);
      if (d > DISTANZA_MAX_KM) continue;
      if (typeof quota === 'number' && typeof s.q === 'number' && Math.abs(s.q - quota) > DISLIVELLO_MAX) continue;
      // conta la distanza, ma anche la differenza di quota (100 m pesano come 2 km)
      const punteggio = d + (typeof quota === 'number' && typeof s.q === 'number' ? Math.abs(s.q - quota) / 50 : 0);
      if (!migliore || punteggio < migliore.punteggio) migliore = Object.assign({ km: d, punteggio }, s);
    }
    return migliore;
  }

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

  // giorni: date 'AAAA-MM-GG' già passate. Restituisce {stazione, giorni: {data: {tmin, tmax, mm}}} o null.
  async function misure(luogo, quota, giorni) {
    await prepara(luogo.paese);
    const s = vicina(luogo, quota);
    if (!s || !giorni.length) return null;
    const chiave = 'staz1:' + s.c + ':' + giorni.join(',');
    const m = await MR.meteo.leggiMemoria(chiave);
    if (m && Date.now() - m.ora < VALIDITA_MS) return m.v;
    const dati = s.f === 'M' ? await metar(s, giorni) : await siag(s, giorni);
    const v = { stazione: s, giorni: dati };
    MR.meteo.scriviMemoria(chiave, { ora: Date.now(), v });
    return v;
  }

  return { vicina, misure, distanzaKm, richiestaIem, prepara };
})();
