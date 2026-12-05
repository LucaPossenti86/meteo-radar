// Fase 4: previsione "corretta" della temperatura.
// 1. riferimento: la stazione vera adatta; se non c'è, i "giorni passati" del servizio (meno affidabile)
// 2. pagella: cosa avevano previsto i modelli 1 e 2 giorni prima, negli ultimi 30 giorni
// 3. si toglie l'errore abituale di ogni modello, separato per giorno (8-20) e notte
// 4. pesi a metà strada tra "tutti uguali" e "chi sbaglia meno conta di più"; servono 10 giorni
// 5. voto onesto: si impara sui giorni pari e si giudica sui dispari, e viceversa
// 6. se la correzione non batte la media semplice nel voto onesto, si torna alla media semplice
// Stesso calcolo del collaudo (strumenti di prova del 5/12/2026).
window.MR = window.MR || {};

MR.correzione = (function () {
  const URL_PASSATE = 'https://previous-runs-api.open-meteo.com/v1/forecast';
  const GIORNI = 31, MIN_GIORNI = 10, MIN_ORE = 100;
  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const giornoNotte = t => { const h = +t.slice(11, 13); return h >= 8 && h < 20 ? 'g' : 'n'; };
  const dataRoma = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).replace(' ', 'T');
  const oraIntera = s => s.slice(0, 13) + ':00';
  const giornoDi = s => s.slice(0, 10);
  const oggiRoma = () => dataRoma(Date.now()).slice(0, 10);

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
    return media(ore, 1);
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
    return media(ore, 4);
  }
  function media(ore, minimo) {
    const out = {};
    for (const [k, v] of Object.entries(ore)) if (v.length >= minimo) out[k] = v.reduce((x, y) => x + y, 0) / v.length;
    return out;
  }

  // ------------------------------------------------ pagella
  function impara(h, rif, modelli, lead, giorniOk) {
    const pag = {};
    for (const [id, famiglia] of modelli) {
      const f = h['temperature_2m_previous_day' + lead + '_' + id];
      if (!f) continue;
      const coppie = [];
      h.time.forEach((t, i) => { if (giorniOk.has(giornoDi(t)) && ok(f[i]) && ok(rif[t])) coppie.push([t, f[i], rif[t]]); });
      if (new Set(coppie.map(c => giornoDi(c[0]))).size < MIN_GIORNI || coppie.length < MIN_ORE) continue;
      const b = {};
      for (const dn of ['g', 'n']) {
        const e = coppie.filter(c => giornoNotte(c[0]) === dn).map(c => c[1] - c[2]);
        b[dn] = e.length ? e.reduce((x, y) => x + y, 0) / e.length : 0;
      }
      const e = coppie.reduce((s, c) => s + Math.abs(c[1] - b[giornoNotte(c[0])] - c[2]), 0) / coppie.length;
      pag[id] = { famiglia, b, e, ore: coppie.length };
    }
    const ids = Object.keys(pag), n = ids.length;
    const inv = ids.map(id => 1 / (pag[id].e * pag[id].e)), s = inv.reduce((x, y) => x + y, 0);
    ids.forEach((id, k) => { pag[id].w = 0.5 / n + 0.5 * inv[k] / s; });
    return pag;
  }

  // valore corretto: media pesata dei modelli presenti, ognuno senza il suo errore abituale
  function corretto(valori, pag, t) {
    let num = 0, den = 0;
    for (const [id, p] of Object.entries(pag)) {
      const v = valori(id);
      if (!ok(v)) continue;
      num += p.w * (v - p.b[giornoNotte(t)]); den += p.w;
    }
    return den ? num / den : null;
  }
  function semplice(valori, modelli) {
    const per = new Map();
    for (const [id, fam] of modelli) {
      const v = valori(id);
      if (!ok(v)) continue;
      if (!per.has(fam)) per.set(fam, []);
      per.get(fam).push(v);
    }
    const m = [...per.values()].map(a => a.reduce((x, y) => x + y, 0) / a.length);
    return m.length ? m.reduce((x, y) => x + y, 0) / m.length : null;
  }

  // Voto onesto: impara sui giorni pari e giudica sui dispari, poi il contrario.
  function votoOnesto(h, rif, modelli, lead, giorni) {
    const es = [], ec = [];
    for (const parte of [0, 1]) {
      const impara_ = new Set(giorni.filter((_, k) => k % 2 === parte));
      const pag = impara(h, rif, modelli, lead, impara_);
      if (!Object.keys(pag).length) continue;
      h.time.forEach((t, i) => {
        if (impara_.has(giornoDi(t)) || !giorni.includes(giornoDi(t)) || !ok(rif[t])) return;
        const val = id => { const f = h['temperature_2m_previous_day' + lead + '_' + id]; return f ? f[i] : null; };
        const a = semplice(val, modelli), c = corretto(val, pag, t);
        if (!ok(a) || !ok(c)) return;
        es.push(Math.abs(a - rif[t])); ec.push(Math.abs(c - rif[t]));
      });
    }
    if (!es.length) return null;
    return { semplice: es.reduce((x, y) => x + y, 0) / es.length, corretta: ec.reduce((x, y) => x + y, 0) / ec.length, ore: es.length };
  }

  // Calcola (o legge dalla memoria) la pagella del luogo. Si rifà al massimo una volta al giorno.
  async function pagella(l, quota, modelli) {
    const oggi = oggiRoma();
    const chiave = 'pagella1:' + l.la + ',' + l.lo + ',' + (quota ?? '') + ':' + oggi;
    const m = await MR.meteo.leggiMemoria(chiave);
    if (m) return m;
    // ore locali del posto (stesso fuso delle misure della stazione)
    const base = { latitude: l.la, longitude: l.lo, timezone: 'auto', past_days: GIORNI, forecast_days: 1 };
    if (ok(quota)) base.elevation = quota;
    const passate = MR.meteo.richiesta(URL_PASSATE, Object.assign({}, base, {
      hourly: 'temperature_2m_previous_day1,temperature_2m_previous_day2', models: modelli.map(x => x[0]).join(','),
    }), 9);
    // riferimento
    const da = new Date(Date.parse(oggi) - GIORNI * 86400000).toISOString().slice(0, 10);
    let rif = null, riferimento = null;
    await MR.osservazioni.prepara(l.paese);
    const s = MR.osservazioni.vicina(l, quota);
    if (s) {
      try {
        rif = s.f === 'M' ? await misureMetar(s, da, oggi) : await misureSiag(s, da, oggi);
        riferimento = { tipo: 'stazione', nome: s.n, codice: s.c, fonte: s.f, km: s.km, quota: s.q };
      } catch (e) { rif = null; }
    }
    if (!rif || Object.keys(rif).length < MIN_GIORNI * 12) {
      const gp = await MR.meteo.richiesta(MR.meteo.URL_PREVISIONI, Object.assign({}, base, { hourly: 'temperature_2m' }), 1);
      rif = {};
      gp.hourly.time.forEach((t, i) => { if (ok(gp.hourly.temperature_2m[i])) rif[t] = gp.hourly.temperature_2m[i]; });
      riferimento = { tipo: 'giorni passati', motivo: s ? 'la stazione ' + s.n + ' non ha abbastanza misure' : 'nessuna stazione vicina e alla stessa quota' };
    }
    const rp = await passate;
    const h = rp.hourly;
    const oggiQui = new Date().toLocaleDateString('sv-SE', { timeZone: rp.timezone || 'Europe/Rome' });
    const giorni = [...new Set(h.time.map(giornoDi))].filter(d => d < oggiQui);
    const pag1 = impara(h, rif, modelli, 1, new Set(giorni));
    const pag2 = impara(h, rif, modelli, 2, new Set(giorni));
    const voto = votoOnesto(h, rif, modelli, 1, giorni);
    const voto2 = votoOnesto(h, rif, modelli, 2, giorni);
    let usa = !!(voto && Object.keys(pag1).length), motivo = '';
    if (!Object.keys(pag1).length) { usa = false; motivo = 'meno di ' + MIN_GIORNI + ' giorni di dati da confrontare'; }
    else if (voto && voto.corretta >= voto.semplice) { usa = false; motivo = 'qui la correzione non batte la media semplice'; }
    const v = { data: oggi, riferimento, giorni: giorni.length, pag1, pag2, voto, voto2, usa, motivo, ora: Date.now() };
    MR.meteo.scriviMemoria(chiave, v);
    return v;
  }

  // Applica la pagella alle previsioni di adesso (risposta oraria con temperature_2m di ogni modello).
  // Oggi e domani: errori a 1 giorno; dal dopodomani: errori a 2 giorni (o a 1 se mancano).
  function applica(p, hourly, oggi) {
    if (!p || !p.usa) return null;
    const domani = new Date(Date.parse(oggi) + 86400000).toISOString().slice(0, 10);
    const T = hourly.time.map((t, i) => {
      if (giornoDi(t) < oggi) return null;
      const pag = giornoDi(t) <= domani || !Object.keys(p.pag2).length ? p.pag1 : p.pag2;
      return corretto(id => { const f = hourly['temperature_2m_' + id]; return f ? f[i] : null; }, pag, t);
    });
    return T;
  }

  return { pagella, applica };
})();
