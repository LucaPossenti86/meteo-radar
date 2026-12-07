// Fase 4: previsione "corretta" della temperatura. Rifatta il 6/12/2026 dopo la prova su 22 stazioni
// (92 giorni, previsioni a 1, 2, 3 e 5 giorni): vedi PIANO_v2.md, note 109–116.
// 1. riferimento: la stazione vera nel posto o appena accanto (entro 3 km e 150 m di dislivello, js/stazioni.js);
//    se non c'è, i "giorni passati" del servizio. Prova del 6/12/2026 (PIANO_v2.md, Appendice B punto 17): una stazione
//    più lontana non batte i giorni passati, e per la minima li peggiora
// 2. pagella: cosa avevano previsto i modelli 1 e 2 giorni prima, negli ultimi 31 giorni
// 3. ora per ora: si toglie l'errore abituale di ogni modello in 8 fasce di 3 ore (l'errore cambia nel corso del giorno)
// 4. minima e massima del giorno: si toglie a parte l'errore abituale della minima e della massima di ogni modello,
//    come nelle previsioni statistiche (MOS) dei servizi meteo. Nella prova la minima è passata da 1,27° a 1,06° di errore
// 5. pesi: ogni modello pesa in proporzione a 1/errore² (chi qui sbaglia meno conta di più); servono 10 giorni
// 6. voto onesto: ogni giorno si giudica imparando solo dai giorni che lo precedono, come succede davvero
//    (il vecchio voto "pari e dispari" prometteva errori più bassi di quelli veri)
// 7. ora per ora, minima e massima si usano ognuna solo se nel voto battono la media semplice; se no resta la media
window.MR = window.MR || {};

MR.correzione = (function () {
  const URL_PASSATE = 'https://previous-runs-api.open-meteo.com/v1/forecast';
  const GIORNI = 31, MIN_GIORNI = 10, MIN_ORE = 100;
  const MIN_FASCIA = 30;      // misure minime in una fascia di 3 ore per stimarne l'errore (circa 10 giorni)
  const MIN_ORE_GIORNO = 18;  // ore misurate perché minima e massima di un giorno contino
  const MIN_GIORNI_VOTO = 5;  // giorni giudicati perché il voto di minima e massima valga
  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const fascia = t => Math.floor(+t.slice(11, 13) / 3);
  const dataRoma = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).replace(' ', 'T');
  const oraIntera = s => s.slice(0, 13) + ':00';
  const giornoDi = s => s.slice(0, 10);
  const oggiRoma = () => dataRoma(Date.now()).slice(0, 10);
  const somma = a => a.reduce((x, y) => x + y, 0);
  const media = a => a.length ? somma(a) / a.length : null;

  // ------------------------------------------------ misure ora per ora
  async function misureMetar(s, da, a) {
    const p = d => '&year' + d[0] + '=' + d[1].slice(0, 4) + '&month' + d[0] + '=' + (+d[1].slice(5, 7)) + '&day' + d[0] + '=' + (+d[1].slice(8, 10));
    const testo = await MR.osservazioni.richiestaIem('https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=' + encodeURIComponent(s.c) +
      '&data=tmpf' + p(['1', da]) + p(['2', a]) + '&tz=' + encodeURIComponent(s.tz || 'Europe/Rome') + '&format=onlycomma&latlon=no&missing=null&trace=null&report_type=3&report_type=4', 'testo');
    const ore = {};
    for (const riga of testo.split('\n').slice(1)) {
      const [, t, f] = riga.split(',');
      if (!t || !f || f === 'null') continue;
      // la misura delle 10:50 vale per le 11:00 (si sposta di mezz'ora e si tiene l'ora)
      const ms = Date.parse(t.replace(' ', 'T') + ':00Z') + 30 * 60000;
      const k = new Date(ms).toISOString().slice(0, 13) + ':00';
      (ore[k] = ore[k] || []).push((parseFloat(f) - 32) * 5 / 9);
    }
    return mediaOraria(ore, 1);
  }
  async function misureSiag(s, da, a) {
    const ore = {};
    let inizio = Date.parse(da), fine = Date.parse(a);
    while (inizio < fine) {
      const fineBlocco = Math.min(inizio + 5 * 86400000, fine);
      const url = 'https://mobility.api.opendatahub.com/v2/flat/MeteoStation/air-temperature/' + new Date(inizio).toISOString().slice(0, 10) + '/' +
        new Date(fineBlocco).toISOString().slice(0, 10) + '?where=' + encodeURIComponent('scode.eq."' + s.c + '",mperiod.eq.600') + '&limit=-1&select=mvalue,mvalidtime';
      const r = await fetch(url);
      if (!r.ok) throw new Error('Open Data Hub ' + r.status);
      for (const x of (await r.json()).data || []) {
        // media dell'ora centrata sull'ora intera (da :30 a :20)
        const ms = Date.parse(x.mvalidtime.replace(' ', 'T').replace('+0000', 'Z')) + 30 * 60000;
        const k = oraIntera(dataRoma(ms));
        (ore[k] = ore[k] || []).push(x.mvalue);
      }
      inizio = fineBlocco;
      await new Promise(ok => setTimeout(ok, 500));
    }
    return mediaOraria(ore, 4);
  }
  function mediaOraria(ore, minimo) {
    const out = {};
    for (const [k, v] of Object.entries(ore)) if (v.length >= minimo) out[k] = somma(v) / v.length;
    return out;
  }
  // Meteotrentino, MeteoSvizzera, Arpa Piemonte: raccolti ogni mattina in dati/ore/ (un file per giorno e per rete,
  // ore di Roma). Il valore dell'ora è già sistemato sull'ora intera (vedi .github/raccolta/raccogli.py).
  // Per Arpa Piemonte il file ha anche minima e massima del giorno pubblicate da Arpa ("estremi").
  // I giorni già scaricati restano in memoria: si riscaricano solo se la raccolta li ha completati (n cambia).
  const RETE_ORE = { T: 'TN', C: 'CH', P: 'PIE', V: 'VDA' };
  let indiceOre = null;
  async function leggiIndiceOre() {
    if (indiceOre && Date.now() - indiceOre.ora < 3600000) return indiceOre.v;
    const r = await fetch('dati/ore/indice.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('raccolta stazioni ' + r.status);
    indiceOre = { ora: Date.now(), v: await r.json() };
    return indiceOre.v;
  }
  async function giornoOre(rete, g, n) {
    const chiave = 'ore2:' + rete + ':' + g;
    const m = await MR.meteo.leggiMemoria(chiave);
    if (m && m.n === n) return m.v;
    const r = await fetch('dati/ore/' + rete + '/' + g + '.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('raccolta stazioni ' + r.status);
    const j = await r.json();
    const v = { ore: j.ore || {}, estremi: j.estremi || {} };
    MR.meteo.scriviMemoria(chiave, { ora: Date.now(), n, v });
    return v;
  }
  async function giorniRaccolta(s, da, a) {
    const rete = RETE_ORE[s.f];
    const giorni = (((await leggiIndiceOre()).fonti || {})[rete] || {}).giorni || {};
    const elenco = Object.keys(giorni).filter(g => g >= da && g < a).sort();
    const file = await Promise.all(elenco.map(g => giornoOre(rete, g, giorni[g]).catch(() => null)));
    return elenco.map((g, k) => [g, file[k]]).filter(x => x[1]);
  }
  async function misureRaccolta(s, da, a) {
    const out = {};
    for (const [g, f] of await giorniRaccolta(s, da, a)) {
      const v = (f.ore || {})[s.c];
      if (v) v.forEach((x, h) => { if (ok(x)) out[g + 'T' + String(h).padStart(2, '0') + ':00'] = x; });
    }
    return out;
  }
  // minima e massima vere del giorno, dove la rete le pubblica (Arpa Piemonte, Valle d'Aosta): { 'AAAA-MM-GG': [min, max] }
  async function estremiRaccolta(s, da, a) {
    const out = {};
    if (s.f !== 'P' && s.f !== 'V') return out;
    for (const [g, f] of await giorniRaccolta(s, da, a)) {
      const e = (f.estremi || {})[s.c];
      if (e && ok(e[0]) && ok(e[1])) out[g] = e;
    }
    return out;
  }
  // GeoSphere Austria: valore orario misurato all'ora intera (verificato il 6/12/2026: è il dato dei 10 minuti
  // che finiscono a quell'ora), ore in UTC.
  async function misureGeosphere(s, da, a) {
    const inizio = new Date(Date.parse(da) - 86400000).toISOString().slice(0, 10); // un giorno prima: le ore di Roma iniziano alle 23 UTC
    const url = 'https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1h?parameters=tl&station_ids=' + encodeURIComponent(s.c) +
      '&start=' + inizio + 'T00:00&end=' + a + 'T00:00&output_format=csv';
    let r = await fetch(url);
    if (r.status >= 500) { await new Promise(x => setTimeout(x, 3000)); r = await fetch(url); } // a volte risponde con un errore passeggero
    if (!r.ok) throw new Error('GeoSphere ' + r.status);
    const righe = (await r.text()).trim().split('\n');
    const intest = righe[0].split(','), it = intest.indexOf('time'), iv = intest.indexOf('tl');
    const out = {};
    for (const riga of righe.slice(1)) {
      const c = riga.split(',');
      if (!c[iv]) continue;
      const k = oraIntera(dataRoma(Date.parse(c[it])));
      if (k.slice(0, 10) >= da) out[k] = parseFloat(c[iv]);
    }
    return out;
  }
  // Temperatura ora per ora di una stazione qualsiasi: { 'AAAA-MM-GGTHH:00' (ora locale): °C }
  function orarie(s, da, a) {
    if (s.f === 'M') return misureMetar(s, da, a);
    if (s.f === 'S') return misureSiag(s, da, a);
    if (s.f === 'A') return misureGeosphere(s, da, a);
    return misureRaccolta(s, da, a);
  }

  // ------------------------------------------------ pagella
  const serie = (h, lead, id) => h['temperature_2m_previous_day' + lead + '_' + id] || null;

  // pesi proporzionali a 1/errore², che sommano a 1
  function pesa(pag, kErr, kPeso) {
    const ids = Object.keys(pag);
    const inv = ids.map(id => 1 / Math.pow(Math.max(pag[id][kErr], 0.05), 2)), s = somma(inv);
    ids.forEach((id, k) => { pag[id][kPeso] = inv[k] / s; });
    return pag;
  }

  // ore (indici) di ogni giorno
  function orePerGiorno(time, giorniOk) {
    const m = new Map();
    time.forEach((t, i) => {
      const d = giornoDi(t);
      if (giorniOk && !giorniOk.has(d)) return;
      if (!m.has(d)) m.set(d, []);
      m.get(d).push(i);
    });
    return m;
  }

  // Ora per ora: errore abituale di ogni modello in ognuna delle 8 fasce di 3 ore.
  // Una fascia con meno di 30 misure (es. aeroporto chiuso di notte) non si corregge.
  function impara(h, rif, modelli, lead, giorniOk) {
    const pag = {};
    for (const [id, famiglia] of modelli) {
      const f = serie(h, lead, id);
      if (!f) continue;
      const coppie = [];
      h.time.forEach((t, i) => { if (giorniOk.has(giornoDi(t)) && ok(f[i]) && ok(rif[t])) coppie.push([fascia(t), f[i] - rif[t], giornoDi(t)]); });
      if (new Set(coppie.map(c => c[2])).size < MIN_GIORNI || coppie.length < MIN_ORE) continue;
      const s = new Array(8).fill(0), n = new Array(8).fill(0);
      for (const [k, err] of coppie) { s[k] += err; n[k]++; }
      const b = s.map((x, k) => n[k] >= MIN_FASCIA ? x / n[k] : 0);
      const e = somma(coppie.map(([k, err]) => Math.abs(err - b[k]))) / coppie.length;
      pag[id] = { famiglia, b, e, ore: coppie.length };
    }
    return pesa(pag, 'e', 'w');
  }

  // Minima e massima: errore abituale della minima e della massima del giorno di ogni modello.
  // Contano solo i giorni con almeno 18 ore misurate (minima e massima vere).
  // est (se c'è): minima e massima del giorno pubblicate dalla stazione { giorno: [min, max] }; dove ci sono
  // valgono loro, confrontate con minima e massima del modello su tutte le ore del giorno.
  function imparaEstremi(h, rif, modelli, lead, giorniOk, est) {
    const perGiorno = orePerGiorno(h.time, giorniOk);
    const pag = {};
    for (const [id, famiglia] of modelli) {
      const f = serie(h, lead, id);
      if (!f) continue;
      const en = [], ex = [];
      for (const [d, idx] of perGiorno) {
        const e = est && est[d];
        if (e) {
          if (idx.length < 23 || idx.some(i => !ok(f[i]))) continue;
          const fv = idx.map(i => f[i]);
          en.push(Math.min(...fv) - e[0]);
          ex.push(Math.max(...fv) - e[1]);
          continue;
        }
        const k = idx.filter(i => ok(rif[h.time[i]]));
        if (k.length < MIN_ORE_GIORNO || k.some(i => !ok(f[i]))) continue;
        const fv = k.map(i => f[i]), ov = k.map(i => rif[h.time[i]]);
        en.push(Math.min(...fv) - Math.min(...ov));
        ex.push(Math.max(...fv) - Math.max(...ov));
      }
      if (en.length < MIN_GIORNI) continue;
      const bn = media(en), bx = media(ex);
      pag[id] = { famiglia, bn, bx, en: media(en.map(x => Math.abs(x - bn))), ex: media(ex.map(x => Math.abs(x - bx))), giorni: en.length };
    }
    pesa(pag, 'en', 'wn');
    return pesa(pag, 'ex', 'wx');
  }

  // valore corretto di un'ora: media pesata dei modelli presenti, ognuno senza il suo errore abituale
  function corretto(valori, pag, t) {
    let num = 0, den = 0;
    for (const [id, p] of Object.entries(pag)) {
      const v = valori(id);
      if (!ok(v)) continue;
      num += p.w * (v - p.b[fascia(t)]); den += p.w;
    }
    return den ? num / den : null;
  }
  // minima e massima corrette sulle ore idx: conta solo chi ha tutte quelle ore (es. ICON-D2 a fine corsa no)
  function estremiCorretti(valori, pagE, idx) {
    let vn = 0, wn = 0, vx = 0, wx = 0;
    for (const [id, p] of Object.entries(pagE)) {
      const v = idx.map(i => valori(id, i));
      if (!v.length || v.some(x => !ok(x))) continue;
      vn += p.wn * (Math.min(...v) - p.bn); wn += p.wn;
      vx += p.wx * (Math.max(...v) - p.bx); wx += p.wx;
    }
    return { tmin: wn ? vn / wn : null, tmax: wx ? vx / wx : null };
  }
  // media semplice per famiglie (quella della mappa)
  function semplice(valori, modelli) {
    const per = new Map();
    for (const [id, fam] of modelli) {
      const v = valori(id);
      if (!ok(v)) continue;
      if (!per.has(fam)) per.set(fam, []);
      per.get(fam).push(v);
    }
    const m = [...per.values()].map(a => somma(a) / a.length);
    return m.length ? somma(m) / m.length : null;
  }

  // Voto onesto "in avanti": ogni giorno si giudica imparando solo dai giorni prima (almeno 10),
  // lasciando in mezzo i giorni che al momento della previsione non erano ancora misurati.
  // Restituisce l'errore medio di media semplice e correzione, ora per ora, sulla minima e sulla massima.
  // est: come in imparaEstremi; dove c'è, minima e massima si giudicano su quelle vere, su tutte le ore del giorno.
  function votoAvanti(h, rif, modelli, lead, giorni, est) {
    const perGiorno = orePerGiorno(h.time, null);
    const r = { ora: [[], []], min: [[], []], max: [[], []] };
    for (let k = MIN_GIORNI + lead; k < giorni.length; k++) {
      const imp = new Set(giorni.slice(0, k - lead));
      const pag = impara(h, rif, modelli, lead, imp);
      if (!Object.keys(pag).length) continue;
      const pagE = imparaEstremi(h, rif, modelli, lead, imp, est);
      const valori = (id, i) => { const f = serie(h, lead, id); return f ? f[i] : null; };
      const e = est && est[giorni[k]];
      const ore = [];
      for (const i of perGiorno.get(giorni[k]) || []) {
        const t = h.time[i];
        if (!ok(rif[t]) && !e) continue;
        const s = semplice(id => valori(id, i), modelli), c = corretto(id => valori(id, i), pag, t);
        if (!ok(s) || !ok(c)) continue;
        if (ok(rif[t])) { r.ora[0].push(Math.abs(s - rif[t])); r.ora[1].push(Math.abs(c - rif[t])); }
        ore.push({ i, s, c, o: rif[t] });
      }
      if (e ? ore.length < 23 : ore.length < MIN_ORE_GIORNO) continue;
      const S = ore.map(x => x.s), C = ore.map(x => x.c);
      const On = e ? e[0] : Math.min(...ore.map(x => x.o)), Ox = e ? e[1] : Math.max(...ore.map(x => x.o));
      let tn = Math.min(...C), tx = Math.max(...C);
      if (Object.keys(pagE).length) {
        const c = estremiCorretti(valori, pagE, ore.map(x => x.i));
        if (ok(c.tmin)) tn = c.tmin;
        if (ok(c.tmax)) tx = c.tmax;
      }
      r.min[0].push(Math.abs(Math.min(...S) - On)); r.min[1].push(Math.abs(tn - On));
      r.max[0].push(Math.abs(Math.max(...S) - Ox)); r.max[1].push(Math.abs(tx - Ox));
    }
    const riassunto = x => x[0].length ? { semplice: media(x[0]), corretta: media(x[1]), n: x[0].length } : null;
    return { ora: riassunto(r.ora), min: riassunto(r.min), max: riassunto(r.max) };
  }

  // Tutti i conti della pagella, a partire dalle previsioni passate (h) e dal riferimento ora per ora (rif).
  // giorni: i giorni già passati e misurati, in ordine.
  // est (facoltativo): minima e massima vere del giorno pubblicate dalla stazione.
  function calcola(h, rif, modelli, giorni, est) {
    const tutti = new Set(giorni);
    const pag1 = impara(h, rif, modelli, 1, tutti), pag2 = impara(h, rif, modelli, 2, tutti);
    const est1 = imparaEstremi(h, rif, modelli, 1, tutti, est), est2 = imparaEstremi(h, rif, modelli, 2, tutti, est);
    const voto = votoAvanti(h, rif, modelli, 1, giorni, est), voto2 = votoAvanti(h, rif, modelli, 2, giorni, est);
    const haPagella = Object.keys(pag1).length > 0;
    const batte = (x, minimo) => !!(x && x.n >= minimo && x.corretta < x.semplice);
    const usa = haPagella && batte(voto.ora, MIN_ORE);
    const usaMin = haPagella && batte(voto.min, MIN_GIORNI_VOTO);
    const usaMax = haPagella && batte(voto.max, MIN_GIORNI_VOTO);
    let motivo = '';
    if (!haPagella) motivo = 'meno di ' + MIN_GIORNI + ' giorni di dati da confrontare';
    else if (!usa && !usaMin && !usaMax) motivo = 'qui la correzione non batte la media semplice';
    return { giorni: giorni.length, pag1, pag2, est1, est2, voto, voto2, usa, usaMin, usaMax, motivo };
  }

  // Arpa Piemonte: per ora si usano solo minima e massima del giorno (provate il 6/12/2026). L'ora per ora si accende
  // dopo una prova come le altre, quando la raccolta avrà almeno 31 giorni. Valle d'Aosta: solo minima e massima.
  const ORE_PROVATE = s => s.f !== 'P' && s.f !== 'V';

  // Calcola (o legge dalla memoria) la pagella del luogo. Si rifà al massimo una volta al giorno.
  async function pagella(l, quota, modelli) {
    const oggi = oggiRoma();
    const chiave = 'pagella7:' + l.la + ',' + l.lo + ',' + (quota ?? '') + ':' + oggi;
    const m = await MR.meteo.leggiMemoria(chiave);
    if (m) return m;
    const da = new Date(Date.parse(oggi) - GIORNI * 86400000).toISOString().slice(0, 10);
    let rif = null, riferimento = null, est = null, sta = null;
    await MR.osservazioni.prepara(l.paese, l);
    // La stazione: la migliore delle prime tre che ha abbastanza misure vere, ora per ora (almeno 120 ore) o
    // minima e massima del giorno pubblicate (almeno 10 giorni, Arpa Piemonte). Se la prima è spenta o la raccolta è
    // appena iniziata, si prova la seconda, poi la terza.
    // Solo stazioni nel posto o appena accanto, alla stessa quota (entro 3 km e 150 m, Valle d'Aosta entro 1 km:
    // MR.osservazioni.perCorrezione).
    // Le reti con correzione: false si mostrano nel pannello delle stazioni ma non correggono.
    const candidate = MR.osservazioni.perCorrezione(l, quota).slice(0, 3);
    const dati = s => ({ nome: s.n, codice: s.c, fonte: s.f, km: s.km, quota: s.q });
    for (const s of candidate) {
      try {
        const [r, e] = await Promise.all([ORE_PROVATE(s) ? orarie(s, da, oggi) : {}, estremiRaccolta(s, da, oggi)]);
        const okR = Object.keys(r).length >= MIN_GIORNI * 12 && new Set(Object.keys(r).map(giornoDi)).size >= MIN_GIORNI;
        const okE = Object.keys(e).length >= MIN_GIORNI;
        if (okR || okE) { sta = s; rif = okR ? r : null; est = okE ? e : null; break; }
      } catch (e) { /* si prova la prossima */ }
    }
    // L'errore abituale dei modelli si impara dove sta la stazione (previsioni passate nel suo punto e alla sua quota),
    // poi si toglie alle previsioni del posto, come nelle previsioni statistiche dei servizi meteo (MOS).
    // Prova del 6/12/2026 (PIANO_v2.md, Appendice B punto 16): meglio che confrontare le previsioni del posto con le
    // misure di una stazione a qualche km e a un'altra quota. Senza stazione si impara nel posto, dai giorni passati.
    // Ore locali del punto (stesso fuso delle misure della stazione).
    const base = sta ? { latitude: sta.la, longitude: sta.lo, elevation: sta.q } : { latitude: l.la, longitude: l.lo };
    if (!sta && ok(quota)) base.elevation = quota;
    Object.assign(base, { timezone: 'auto', past_days: GIORNI, forecast_days: 1 });
    const passate = MR.meteo.richiesta(URL_PASSATE, Object.assign({}, base, {
      hourly: 'temperature_2m_previous_day1,temperature_2m_previous_day2', models: modelli.map(x => x[0]).join(','),
    }), 9);
    if (rif) riferimento = Object.assign({ tipo: 'stazione' }, dati(sta));
    else {
      const gp = await MR.meteo.richiesta(MR.meteo.URL_PREVISIONI, Object.assign({}, base, { hourly: 'temperature_2m' }), 1);
      rif = {};
      gp.hourly.time.forEach((t, i) => { if (ok(gp.hourly.temperature_2m[i])) rif[t] = gp.hourly.temperature_2m[i]; });
      riferimento = { tipo: 'giorni passati', motivo: sta ? 'la stazione ' + sta.n + ' ha per ora solo minima e massima del giorno'
        : candidate.length ? (candidate.length > 1 ? 'le stazioni ' + candidate.map(s => s.n).join(', ') + ' non hanno'
        : 'la stazione ' + candidate[0].n + ' non ha') + ' abbastanza misure'
        : 'non c\'è una stazione nel posto (' + MR.osservazioni.regola() + ')' };
    }
    if (est) riferimento.estremi = dati(sta);
    const rp = await passate;
    const h = rp.hourly;
    const oggiQui = new Date().toLocaleDateString('sv-SE', { timeZone: rp.timezone || 'Europe/Rome' });
    const giorni = [...new Set(h.time.map(giornoDi))].filter(d => d < oggiQui);
    const v = Object.assign({ data: oggi, riferimento, ora: Date.now() }, calcola(h, rif, modelli, giorni, est));
    MR.meteo.scriviMemoria(chiave, v);
    return v;
  }

  // Temperatura corretta ora per ora sulle previsioni di adesso (risposta oraria con temperature_2m di ogni modello).
  // Oggi e domani: errori a 1 giorno; dal dopodomani: errori a 2 giorni (o a 1 se mancano).
  // La prova ha mostrato che per i giorni più lontani la pagella a 2 giorni va meglio di quella dello stesso anticipo.
  function applica(p, hourly, oggi) {
    if (!p || !p.usa) return null;
    const domani = new Date(Date.parse(oggi) + 86400000).toISOString().slice(0, 10);
    return hourly.time.map((t, i) => {
      if (giornoDi(t) < oggi) return null;
      const pag = giornoDi(t) <= domani || !Object.keys(p.pag2).length ? p.pag1 : p.pag2;
      return corretto(id => { const f = hourly['temperature_2m_' + id]; return f ? f[i] : null; }, pag, t);
    });
  }

  // Minima e massima corrette per ogni giorno da oggi in poi: { data: { tmin, tmax } }.
  // Un valore è null quando lì la correzione non batte la media semplice: allora vale la media.
  function estremi(p, hourly, oggi) {
    if (!p || !(p.usa || p.usaMin || p.usaMax)) return null;
    const domani = new Date(Date.parse(oggi) + 86400000).toISOString().slice(0, 10);
    const T = applica(p, hourly, oggi);
    const valori = (id, i) => { const f = hourly['temperature_2m_' + id]; return f ? f[i] : null; };
    const out = {};
    for (const [d, idx] of orePerGiorno(hourly.time, null)) {
      if (d < oggi || idx.length < 20) continue;
      const pagE = d > domani && Object.keys(p.est2 || {}).length ? p.est2 : p.est1;
      const e = pagE && Object.keys(pagE).length ? estremiCorretti(valori, pagE, idx) : { tmin: null, tmax: null };
      const tc = T ? idx.map(i => T[i]).filter(ok) : [];
      const daOre = tc.length === idx.length;
      out[d] = {
        tmin: p.usaMin ? (ok(e.tmin) ? e.tmin : daOre ? Math.min(...tc) : null) : null,
        tmax: p.usaMax ? (ok(e.tmax) ? e.tmax : daOre ? Math.max(...tc) : null) : null,
      };
    }
    return out;
  }

  return { pagella, applica, estremi, calcola, orarie, estremiRaccolta };
})();
