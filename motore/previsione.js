// Media per famiglie (prima dentro ogni famiglia, poi tra le famiglie), simbolo ricavato dai valori,
// affidabilità, voto bel tempo, probabilità dall'ensemble, dati in quota.
window.MR = window.MR || {};

MR.previsione = (function () {
  const FASCE = [
    { nome: 'Notte', da: 0, a: 6, notte: true },
    { nome: 'Mattina', da: 6, a: 12, notte: false },
    { nome: 'Pomeriggio', da: 12, a: 18, notte: false },
    { nome: 'Sera', da: 18, a: 24, notte: true },
  ];
  const GIORNATA = { nome: 'Giornata intera', da: 8, a: 20, notte: false };
  // Simbolo del giorno (8/12/2026, richiesta di Luca): guarda tutte le 24 ore, così la pioggia della sera o della notte
  // non sparisce (prima il simbolo veniva solo dalle 8-20). Voto e finestra restano sulle 8-20.
  const GIORNO_INTERO = { nome: 'Giorno intero', da: 0, a: 24, notte: false };
  const SOGLIA_PIOGGIA = 0.2; // mm in un'ora: "piove"
  // Finestre di bel tempo (7/12/2026, calcolo nel motore deciso da Luca). Soglie di partenza, da sostituire con quelle di Luca
  // (decisione aperta n. 5 del piano): si possono cambiare da fuori, MR.previsione.SOGLIE_FINESTRA.vento = 40, ecc.
  const SOGLIE_FINESTRA = { pioggia: 20, temporali: 20, vento: 20, visibilita: 5000 }; // vento 20 dall'8/12/2026 (soglie 20/40/60 di Luca)

  // Nome breve -> dato di Open-Meteo. Ogni modello contribuisce solo ai dati che ha.
  const DATI = {
    T: 'temperature_2m', TA: 'apparent_temperature', P: 'precipitation', C: 'cloud_cover',
    PP: 'precipitation_probability', V: 'wind_speed_10m', R: 'wind_gusts_10m',
    NEVE: 'snowfall', CL: 'cloud_cover_low', CM: 'cloud_cover_mid', CH: 'cloud_cover_high',
    SOLE: 'sunshine_duration', UR: 'relative_humidity_2m', CAPE: 'cape',
    QN: 'snowfall_height', NS: 'snow_depth', VIS: 'visibility', LI: 'lifted_index', UV: 'uv_index', FUL: 'lightning_potential',
  };
  const LIVELLI = [1000, 925, 850, 700, 600, 500];

  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const media = a => { const v = a.filter(ok); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const massimo = a => { const v = a.filter(ok); return v.length ? Math.max(...v) : null; };
  const minimo = a => { const v = a.filter(ok); return v.length ? Math.min(...v) : null; };

  // Valore alla quota del posto, interpolando tra i livelli di pressione (punti {z, v}).
  function aQuota(quota, punti) {
    const p = punti.filter(x => ok(x.z) && ok(x.v)).sort((a, b) => a.z - b.z);
    if (p.length < 2) return null;
    let a = p[0], b = p[1];
    for (let i = 0; i < p.length - 1; i++) {
      if (quota >= p[i].z && quota <= p[i + 1].z) { a = p[i]; b = p[i + 1]; break; }
      if (quota > p[i + 1].z) { a = p[i]; b = p[i + 1]; }
    }
    if (b.z === a.z) return a.v;
    return a.v + (b.v - a.v) * (quota - a.z) / (b.z - a.z);
  }
  // compatibilità con la fase 1: livelli {t, z}
  function ariaLibera(quota, livelli) { return aQuota(quota, livelli.map(l => ({ z: l.z, v: l.t }))); }

  // Quota dello zero termico dai livelli (punti {z, v} con v = temperatura). null se non si capisce.
  function zeroDaLivelli(punti) {
    const p = punti.filter(x => ok(x.z) && ok(x.v)).sort((a, b) => a.z - b.z);
    if (p.length < 2) return null;
    if (p[0].v <= 0) return p[0].z; // già sotto zero al livello più basso
    for (let i = 0; i < p.length - 1; i++) {
      if (p[i].v > 0 && p[i + 1].v <= 0) return p[i].z + (p[i + 1].z - p[i].z) * p[i].v / (p[i].v - p[i + 1].v);
    }
    return null;
  }

  // Temperatura percepita col vento (formula canadese), valida fino a 10 °C e con vento da 5 km/h.
  function ventoFreddo(t, v) {
    if (!ok(t) || !ok(v)) return t;
    if (t > 10 || v < 4.8) return t;
    const e = Math.pow(v, 0.16);
    return 13.12 + 0.6215 * t - 11.37 * e + 0.3965 * t * e;
  }

  // Estrae per ogni modello le serie orarie. Per i posti esposti temperatura e vento sono quelli
  // dell'aria libera alla quota del posto, e la percepita è calcolata col vento in quota.
  function serieModelli(risposta, punto, modelli) {
    const h = risposta.hourly, n = h.time.length, out = [];
    const quota = typeof punto.q === 'number' ? punto.q : risposta.elevation;
    for (const [id, famiglia] of modelli) {
      const g = k => h[k + '_' + id] || null;
      const s = { id, famiglia };
      for (const [breve, nome] of Object.entries(DATI)) s[breve] = g(nome);
      s.W = g('weather_code');
      s.DIR = g('wind_direction_10m');
      const liv = LIVELLI.map(p => ({ t: g('temperature_' + p + 'hPa'), z: g('geopotential_height_' + p + 'hPa'), v: g('wind_speed_' + p + 'hPa') }))
        .filter(l => l.t && l.z);
      if (punto.e) {
        if (liv.length >= 2) {
          s.T = new Array(n).fill(null).map((_, i) => aQuota(quota, liv.map(l => ({ z: l.z[i], v: l.t[i] }))));
          const conVento = liv.filter(l => l.v);
          s.V = conVento.length >= 2 ? new Array(n).fill(null).map((_, i) => aQuota(quota, conVento.map(l => ({ z: l.z[i], v: l.v[i] })))) : null;
          s.TA = s.V ? s.T.map((t, i) => ventoFreddo(t, s.V[i])) : null;
        } else { s.T = null; s.TA = null; s.V = null; }
      }
      // zero termico: dal modello se lo dà, altrimenti dai livelli (con la temperatura al suolo)
      const zt = g('freezing_level_height');
      if (zt && zt.some(ok)) s.ZT = zt;
      else if (liv.length >= 2) {
        const t2 = g('temperature_2m');
        s.ZT = new Array(n).fill(null).map((_, i) => zeroDaLivelli(liv.map(l => ({ z: l.z[i], v: l.t[i] }))
          .concat(t2 && ok(t2[i]) && !punto.e ? [{ z: quota, v: t2[i] }] : [])));
      } else s.ZT = null;
      const haDati = ['T', 'P', 'C', 'W', 'V', 'ZT'].some(k => s[k] && s[k].some(ok));
      if (haDati) out.push(s);
    }
    return out;
  }

  // Media per famiglie di un valore all'ora i: f(modello, i) -> numero o null.
  function perFamiglie(mod, i, f) {
    const perF = new Map();
    for (const m of mod) {
      const v = f(m, i);
      if (!ok(v)) continue;
      if (!perF.has(m.famiglia)) perF.set(m.famiglia, []);
      perF.get(m.famiglia).push(v);
    }
    return media([...perF.values()].map(a => a.reduce((x, y) => x + y, 0) / a.length));
  }
  const valore = k => (m, i) => (m[k] ? m[k][i] : null);
  const codice = test => (m, i) => (m.W && ok(m.W[i]) ? (test(m.W[i]) ? 1 : 0) : null);
  const eNeve = c => (c >= 71 && c <= 77) || c === 85 || c === 86;
  const eTemporale = c => c >= 95;
  const eNebbia = c => c === 45 || c === 48;

  // Direzione media del vento (media dei vettori)
  function direzione(mod, i) {
    let x = 0, y = 0, n = 0;
    for (const m of mod) {
      if (!m.DIR || !ok(m.DIR[i])) continue;
      const r = m.DIR[i] * Math.PI / 180; x += Math.sin(r); y += Math.cos(r); n++;
    }
    if (!n) return null;
    return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
  }

  const percentile = (a, p) => { const v = a.filter(ok).sort((x, y) => x - y); if (!v.length) return null; const k = (v.length - 1) * p, f = Math.floor(k); return v[f] + (v[Math.min(f + 1, v.length - 1)] - v[f]) * (k - f); };

  // Ensemble: per ogni ora le temperature dei membri e la pioggia dei membri.
  function membriEnsemble(ens, tempi) {
    if (!ens || !ens.hourly) return null;
    const h = ens.hourly, pos = new Map(h.time.map((t, i) => [t, i]));
    const chiavi = base => Object.keys(h).filter(k => k === base || k.startsWith(base + '_member'));
    const kT = chiavi('temperature_2m'), kP = chiavi('precipitation');
    if (!kT.length && !kP.length) return null;
    return {
      membri: Math.max(kT.length, kP.length),
      ora: tempi.map(t => {
        const j = pos.get(t);
        if (j === undefined) return null;
        return { T: kT.map(k => h[k][j]), P: kP.map(k => h[k][j]) };
      }),
    };
  }

  function riassumi(risposta, punto, modelli, opzioni) {
    opzioni = opzioni || {};
    const tempi = risposta.hourly.time;
    const mod = serieModelli(risposta, punto, modelli);
    const ens = membriEnsemble(opzioni.ensemble, tempi);
    const n = tempi.length;
    const ora = [];
    for (let i = 0; i < n; i++) {
      const o = {
        T: perFamiglie(mod, i, valore('T')), P: perFamiglie(mod, i, valore('P')),
        C: perFamiglie(mod, i, valore('C')), PP: perFamiglie(mod, i, valore('PP')),
        neve: perFamiglie(mod, i, codice(eNeve)), temporale: perFamiglie(mod, i, codice(eTemporale)),
        nebbia: perFamiglie(mod, i, codice(eNebbia)),
      };
      if (opzioni.dettaglio) {
        for (const k of ['TA', 'V', 'R', 'ZT', 'NEVE', 'CL', 'CM', 'CH', 'SOLE', 'UR', 'CAPE', 'QN', 'NS', 'VIS', 'LI', 'UV', 'FUL']) o[k] = perFamiglie(mod, i, valore(k));
        o.DIR = direzione(mod, i);
      }
      const e = ens && ens.ora[i];
      if (e) {
        o.eT10 = percentile(e.T, 0.1); o.eT90 = percentile(e.T, 0.9);
        const p = e.P.filter(ok);
        o.eP = p.length ? p.filter(x => x >= SOGLIA_PIOGGIA).length / p.length * 100 : null;
        o.ePmembri = e.P;
      }
      ora.push(o);
    }
    // oggi nel fuso del posto
    const oggi = new Date(Date.now() + risposta.utc_offset_seconds * 1000).toISOString().slice(0, 10);
    const giorni = [];
    const perData = {};
    tempi.forEach((t, i) => { const d = t.slice(0, 10); (perData[d] = perData[d] || []).push(i); });
    const famiglieNomi = [...new Set(mod.filter(m => m.T && m.T.some(ok)).map(m => m.famiglia))];
    for (const data of Object.keys(perData)) {
      const idx = perData[data];
      if (idx.length < 24) continue;
      const rel = Math.round((Date.parse(data) - Date.parse(oggi)) / 86400000);
      const Tg = idx.map(i => ora[i].T).filter(ok);
      // minime e massime di ogni famiglia (media dei modelli della famiglia, ora per ora)
      const famiglie = famiglieNomi.map(nome => {
        const delGruppo = mod.filter(m => m.famiglia === nome);
        const v = idx.map(i => perFamiglie(delGruppo, i, valore('T'))).filter(ok);
        return { nome, max: v.length ? Math.max(...v) : null, min: v.length ? Math.min(...v) : null, modelli: delGruppo.filter(m => m.T && idx.some(i => ok(m.T[i]))).length };
      }).filter(f => f.max !== null);
      const massime = famiglie.map(f => f.max);
      const scarto = massime.length > 1 ? Math.max(...massime) - Math.min(...massime) : null;
      const giorno = {
        data, rel,
        tmin: Tg.length ? Math.min(...Tg) : null, tmax: Tg.length ? Math.max(...Tg) : null,
        famiglie, scarto,
        affidabilita: scarto === null ? null : scarto < 1.5 ? 'alta' : scarto <= 3 ? 'media' : 'bassa',
        mm: idx.reduce((x, i) => x + (ora[i].P || 0), 0),
      };
      giorno.giornata = fascia(ora, idx, GIORNATA, rel < 0, !!punto.e);
      giorno.giornata.tmin = giorno.tmin; giorno.giornata.tmax = giorno.tmax;
      giorno.fasce = FASCE.map(f => fascia(ora, idx, f, rel < 0, !!punto.e));
      giorno.simbolo = fascia(ora, idx, GIORNO_INTERO, rel < 0, !!punto.e).simbolo;
      // probabilità di almeno 1 mm nel giorno, dai membri dell'ensemble
      if (ens && rel >= 0) {
        const tot = new Array(ens.membri).fill(0);
        let ore = 0;
        idx.forEach(i => { const m = ora[i].ePmembri; if (m) { ore++; m.forEach((v, k) => { if (ok(v)) tot[k] += v; }); } });
        giorno.prob1mm = ore >= 20 ? tot.filter(x => x >= 1).length / tot.length * 100 : null;
      }
      if (opzioni.dettaglio) Object.assign(giorno, dettaglioGiorno(ora, idx));
      giorni.push(giorno);
    }
    const r = {
      giorni, quotaServizio: risposta.elevation, modelliInUso: mod.filter(m => m.T && m.T.some(ok)).length,
      famiglieInUso: famiglieNomi.length, ensemble: ens ? ens.membri : 0, utcOffset: risposta.utc_offset_seconds,
    };
    if (opzioni.dettaglio) {
      r.tempi = tempi;
      r.ore = ora.map(o => { const c = Object.assign({}, o); delete c.ePmembri; return c; });
      r.famiglieOrarie = famiglieNomi.map(nome => ({ nome, T: tempi.map((_, i) => perFamiglie(mod.filter(m => m.famiglia === nome), i, valore('T'))) }));
      r.modelli = mod.map(m => ({ id: m.id, famiglia: m.famiglia, T: !!(m.T && m.T.some(ok)) }));
    }
    return r;
  }

  // Un'ora "buona" per stare fuori: probabilità di pioggia sotto soglia (ensemble se c'è, altrimenti modelli; senza probabilità
  // si guarda la quantità, meno di 0,2 mm), quota di famiglie con temporale sotto soglia, vento medio sotto soglia (nei posti
  // esposti è già il vento in quota), visibilità sopra soglia. Un dato che manca non esclude l'ora.
  // Restituisce {buona, motivi: ['pioggia', 'temporali', 'vento', 'visibilita'] che non vanno}.
  function oraBuona(o, soglie) {
    const s = soglie || SOGLIE_FINESTRA, motivi = [];
    const prob = ok(o.eP) ? o.eP : o.PP;
    if (ok(prob) ? prob >= s.pioggia : (ok(o.P) && o.P >= SOGLIA_PIOGGIA)) motivi.push('pioggia');
    if (ok(o.temporale) && o.temporale * 100 >= s.temporali) motivi.push('temporali');
    if (ok(o.V) && o.V >= s.vento) motivi.push('vento');
    if (ok(o.VIS) && o.VIS < s.visibilita) motivi.push('visibilita');
    return { buona: motivi.length === 0, motivi };
  }
  // Finestre di un giorno: tratti di ore buone consecutive {da, a (esclusa), ore}, ore locali 0–24.
  // migliore = la più lunga che tocca le ore di luce larghe (5–21), a parità la prima; dopo = cosa la chiude.
  // Temporali: temporaliDa = prima ora con rischio sopra soglia, temporaliPicco = ora col rischio più alto (null se mai).
  // luce (facoltativa, dal 7/12/2026 sera): h => true se l'ora h è di giorno (tra alba e tramonto). Le ore di buio non entrano
  // nelle finestre: una finestra che finisce al tramonto ha come motivo 'buio'.
  function finestreGiorno(ora, idx, soglie, luce) {
    const s = soglie || SOGLIE_FINESTRA;
    const giudizi = idx.map((i, h) => (luce && !luce(h)) ? { buona: false, motivi: ['buio'] } : oraBuona(ora[i], s));
    const finestre = [];
    let da = -1;
    for (let h = 0; h <= giudizi.length; h++) {
      if (h < giudizi.length && giudizi[h].buona) { if (da < 0) da = h; }
      else if (da >= 0) { finestre.push({ da, a: h, ore: h - da }); da = -1; }
    }
    const diGiorno = finestre.filter(f => f.a > 5 && f.da < 21);
    const migliore = (diGiorno.length ? diGiorno : finestre).reduce((b, f) => (!b || f.ore > b.ore ? f : b), null);
    const dopo = migliore && migliore.a < giudizi.length ? giudizi[migliore.a].motivi : [];
    const rischio = idx.map(i => ok(ora[i].temporale) ? ora[i].temporale * 100 : null);
    const primo = rischio.findIndex(x => ok(x) && x >= s.temporali);
    const max = massimo(rischio);
    return {
      finestre, finestraMigliore: migliore, finestraDopo: dopo, oreBuone: giudizi.filter(g => g.buona).length,
      temporaliDa: primo >= 0 ? primo : null, temporaliPicco: ok(max) && max >= s.temporali ? rischio.indexOf(max) : null,
    };
  }

  // Valori del giorno per la scheda (vento, percepita, neve, zero termico, temporali, ...).
  function dettaglioGiorno(ora, idx) {
    const col = k => idx.map(i => ora[i][k]);
    const T = col('T');
    const giorno = idx.slice(8, 20);
    return {
      vMax: massimo(col('V')), rMax: massimo(col('R')),
      taMin: minimo(col('TA')), taMax: massimo(col('TA')),
      neveCm: col('NEVE').reduce((s, x) => s + (ok(x) ? x : 0), 0),
      ztMin: minimo(col('ZT')), ztMax: massimo(col('ZT')),
      qnMin: minimo(col('QN')),
      manto: media(col('NS')),
      sole: col('SOLE').reduce((s, x) => s + (ok(x) ? x : 0), 0) / 3600,
      uvMax: massimo(col('UV')), capeMax: massimo(col('CAPE')), liMin: minimo(col('LI')), fulMax: massimo(col('FUL')),
      visMin: minimo(giorno.map(i => ora[i].VIS)),
      probTemporale: (() => { const v = col('temporale').filter(ok); return v.length ? Math.max(...v) * 100 : null; })(),
      rigelo: T.some(x => ok(x) && x > 0.5) && T.some(x => ok(x) && x < -0.5),
      gelo: T.some(ok) && T.filter(ok).every(x => x < 0),
      ...finestreGiorno(ora, idx),
    };
  }

  // esposto: posto esposto (cima, passo): il vento è già quello in quota e le raffiche a 10 m non contano nel voto.
  function fascia(ora, idx, f, passato, esposto) {
    const ore = idx.slice(f.da, f.a).map(i => ora[i]);
    const T = ore.map(o => o.T).filter(ok);
    const piovose = ore.filter(o => ok(o.P) && o.P >= SOGLIA_PIOGGIA).length;
    const prob = ore.map(o => o.PP).filter(ok);
    const s = {
      nome: f.nome, notte: f.notte,
      tmin: T.length ? Math.min(...T) : null, tmax: T.length ? Math.max(...T) : null, tmedia: media(T),
      nuvole: media(ore.map(o => o.C)),
      mm: ore.reduce((x, o) => x + (o.P || 0), 0),
      orePioggia: piovose, frazionePioggia: ore.length ? piovose / ore.length : 0,
      prob: (!passato && prob.length) ? Math.max(...prob) : null, probFonte: 'modelli',
      neve: media(ore.map(o => o.neve)), temporale: media(ore.map(o => o.temporale)), nebbia: media(ore.map(o => o.nebbia)),
      temporaleMax: massimo(ore.map(o => o.temporale)), tminFascia: T.length ? Math.min(...T) : null, esposto: !!esposto,
    };
    // con l'ensemble: probabilità che piova almeno in un'ora della fascia (quota di membri)
    const membri = ore.map(o => o.ePmembri).filter(Boolean);
    if (!passato && membri.length === ore.length && membri.length) {
      const nm = membri[0].length;
      let si = 0, validi = 0;
      for (let k = 0; k < nm; k++) {
        const v = membri.map(m => m[k]).filter(ok);
        if (!v.length) continue;
        validi++;
        if (v.some(x => x >= SOGLIA_PIOGGIA)) si++;
      }
      if (validi) { s.prob = si / validi * 100; s.probFonte = 'ensemble'; }
    }
    if (ore.length && ore[0].V !== undefined) {
      s.vMax = massimo(ore.map(o => o.V)); s.rMax = massimo(ore.map(o => o.R));
      s.taMin = minimo(ore.map(o => o.TA)); s.taMax = massimo(ore.map(o => o.TA));
    }
    s.simbolo = simbolo(s);
    const vv = valuta(s);
    s.voto = vv.voto; s.motivi = vv.motivi;
    return s;
  }

  // Simbolo ricavato dai valori medi: non mostra mai pioggia con probabilità sotto il 30%.
  function simbolo(s) {
    if (s.tmedia === null) return 'nessun-dato';
    const bagnato = s.orePioggia >= 1 && (s.prob === null || s.prob >= 30);
    if (bagnato) {
      if (s.neve >= 0.5) return 'neve';
      if (s.temporale >= 0.3) return 'temporale';
      return s.frazionePioggia < 0.34 ? 'rovesci' : 'pioggia';
    }
    if (s.nebbia >= 0.5) return 'nebbia';
    const c = s.nuvole ?? 0;
    return c < 20 ? 'sereno' : c < 50 ? 'poco-nuvoloso' : c < 85 ? 'nuvoloso' : 'coperto';
  }

  // Simbolo di una sola ora (per la tabella ora per ora): stesse regole delle fasce.
  // prob: probabilità che piova in quell'ora (null per le ore passate).
  function simboloOra(o, prob) {
    const piove = ok(o.P) && o.P >= SOGLIA_PIOGGIA ? 1 : 0;
    return simbolo({ tmedia: ok(o.T) ? o.T : null, orePioggia: piove, frazionePioggia: piove, prob: ok(prob) ? prob : null,
      neve: o.neve, temporale: o.temporale, nebbia: o.nebbia, nuvole: o.C });
  }

  // Voto bel tempo da 1 a 10 (dalla v37, scelta di Luca; prima era da 1 a 5).
  // Parte da 10 e toglie punti. Cielo, pioggia e nebbia come prima; dal 7/12/2026 sera (decisione di Luca) anche
  // temporali, vento, raffiche e freddo percepito. Un dato che manca non toglie punti (la mappa senza vento, i giorni lontani…).
  //   nuvole medie   sopra 20 / 40 / 75 %            −1 / −2 / −4
  //   pioggia        ore piovose >0 / >25 / >50 %     −2 / −4 / −6   (solo se la probabilità è almeno 30 %)
  //   nebbia         metà delle ore o più             −2
  //   temporali      rischio massimo da 20 / 40 %     −1 / −2        (quota di famiglie di modelli col temporale)
  //   vento medio    da 10 / 20 / 40 / 60 km/h        −1 / −2 / −3 / −4  (sotto 10 km/h niente: scelta di Luca; nei posti esposti è in quota; 20/40/60 dall'8/12/2026)
  //   raffiche       da 50 km/h                       −1             (non nei posti esposti: a 10 m non dicono il vento in quota)
  //   percepita min  sotto −15 / −25 °C               −1 / −2
  // valuta(s) restituisce {voto, motivi: [{k, punti}]}; voto(s) solo il numero.
  const SOGLIE_VOTO = {
    vento: [[60, 4], [40, 3], [20, 2], [10, 1]], raffiche: [[50, 1]], temporali: [[40, 2], [20, 1]], freddo: [[-25, 2], [-15, 1]],
  };
  const NOMI_VOTO = { nuvole: 'nuvole', pioggia: 'pioggia', nebbia: 'nebbia', temporali: 'temporali', vento: 'vento', raffiche: 'raffiche', freddo: 'freddo' };
  function valuta(s) {
    if (s.tmedia === null) return { voto: null, motivi: [] };
    const motivi = [], togli = (k, punti) => { if (punti > 0) motivi.push({ k, punti }); };
    const c = s.nuvole ?? 0;
    togli('nuvole', c > 75 ? 4 : c > 40 ? 2 : c > 20 ? 1 : 0);
    const conta = s.prob === null || s.prob === undefined || s.prob >= 30;
    togli('pioggia', !conta ? 0 : s.frazionePioggia > 0.5 ? 6 : s.frazionePioggia > 0.25 ? 4 : s.frazionePioggia > 0 ? 2 : 0);
    togli('nebbia', s.nebbia >= 0.5 ? 2 : 0);
    const sopra = (x, scala) => { if (!ok(x)) return 0; for (const [soglia, p] of scala) if (x >= soglia) return p; return 0; };
    const ts = ok(s.temporaleMax) ? s.temporaleMax : s.temporale;
    togli('temporali', ok(ts) ? sopra(ts * 100, SOGLIE_VOTO.temporali) : 0);
    togli('vento', sopra(s.vMax, SOGLIE_VOTO.vento));
    if (!s.esposto) togli('raffiche', sopra(s.rMax, SOGLIE_VOTO.raffiche));
    if (ok(s.taMin)) { for (const [soglia, p] of SOGLIE_VOTO.freddo) if (s.taMin < soglia) { togli('freddo', p); break; } }
    const tot = motivi.reduce((x, m) => x + m.punti, 0);
    return { voto: Math.max(1, Math.min(10, 10 - tot)), motivi };
  }
  function voto(s) { return valuta(s).voto; }

  return { riassumi, valuta, voto, SOGLIE_VOTO, NOMI_VOTO, oraBuona, finestreGiorno, SOGLIE_FINESTRA, FASCE, GIORNATA, ariaLibera, aQuota, zeroDaLivelli, ventoFreddo, percentile, simboloOra };
})();
