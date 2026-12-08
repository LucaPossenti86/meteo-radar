// MOTORE · scheda di un posto: scarica tutti i modelli, li unisce (media per famiglie), aggiunge ensemble,
// storico, mare, pagella e correzione con la stazione, bollettino valanghe, stazione vicina.
// Qui NON si disegna niente: le funzioni restituiscono dati. L'interfaccia (da riprogettare) li mostra come vuole.
// Ricavato da js/scheda.js di Meteo Radar v38 (7/12/2026): stessi calcoli, stesse soglie, stesse chiamate.
window.MR = window.MR || {};

MR.scheda = (function () {
  // ------------------------------------------------ modelli (fase 3)
  const MODELLI_TUTTI = [
    ['icon_global', 'ICON'], ['icon_eu', 'ICON'], ['icon_d2', 'ICON'], ['italia_meteo_arpae_icon_2i', 'ICON'],
    ['meteoswiss_icon_ch1', 'ICON'], ['meteoswiss_icon_ch2', 'ICON'],
    ['ecmwf_ifs', 'ECMWF'], ['ecmwf_ifs025', 'ECMWF'], ['ecmwf_aifs025_single', 'ECMWF'],
    ['meteofrance_arpege_europe', 'Météo-France'], ['meteofrance_arome_france', 'Météo-France'], ['meteofrance_arome_france_hd', 'Météo-France'],
    ['knmi_harmonie_arome_europe', 'HARMONIE'], ['dmi_harmonie_arome_europe', 'HARMONIE'],
    ['gfs_global', 'GFS'], ['ukmo_global_deterministic_10km', 'UKMO'], ['gem_global', 'GEM'], ['jma_gsm', 'JMA'], ['cma_grapes_global', 'CMA'],
  ];
  // un modello per famiglia, per i dati che non tutti i modelli danno
  const RAPPRESENTANTI = [
    ['icon_seamless', 'ICON'], ['ecmwf_ifs025', 'ECMWF'], ['meteofrance_seamless', 'Météo-France'], ['knmi_seamless', 'HARMONIE'],
    ['gfs_seamless', 'GFS'], ['ukmo_seamless', 'UKMO'], ['gem_seamless', 'GEM'], ['jma_gsm', 'JMA'], ['cma_grapes_global', 'CMA'],
  ];
  // modelli locali che coprono solo un paese: si aggiungono lì (fuori dal loro territorio non danno dati)
  const MODELLI_LOCALI = { GB: [['ukmo_uk_deterministic_2km', 'UKMO']], IE: [['ukmo_uk_deterministic_2km', 'UKMO']] };
  const modelliPer = l => MODELLI_TUTTI.concat(MODELLI_LOCALI[l.paese] || []);
  const QUOTA_MODELLI = [['icon_seamless', 'ICON'], ['gfs_seamless', 'GFS'], ['italia_meteo_arpae_icon_2i', 'ICON']];
  const NOMI_MODELLI = { icon_global: 'ICON mondiale', icon_eu: 'ICON europeo', icon_d2: 'ICON-D2', italia_meteo_arpae_icon_2i: 'ICON-2I (Italia)',
    meteoswiss_icon_ch1: 'ICON svizzero 1 km', meteoswiss_icon_ch2: 'ICON svizzero 2 km', ecmwf_ifs: 'ECMWF 9 km', ecmwf_ifs025: 'ECMWF 25 km',
    ecmwf_aifs025_single: 'ECMWF AIFS', meteofrance_arpege_europe: 'ARPEGE', meteofrance_arome_france: 'AROME', meteofrance_arome_france_hd: 'AROME HD',
    knmi_harmonie_arome_europe: 'HARMONIE olandese', dmi_harmonie_arome_europe: 'HARMONIE danese', gfs_global: 'GFS', ukmo_global_deterministic_10km: 'UKMO', ukmo_uk_deterministic_2km: 'UKMO inglese 2 km',
    gem_global: 'GEM', jma_gsm: 'JMA', cma_grapes_global: 'CMA' };

  const DATI_TUTTI = ['temperature_2m', 'apparent_temperature', 'precipitation', 'wind_speed_10m', 'wind_gusts_10m', 'cloud_cover'];
  const DATI_RAPPR = ['weather_code', 'snowfall', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'wind_direction_10m',
    'sunshine_duration', 'relative_humidity_2m', 'precipitation_probability', 'cape'];
  const DATI_QUOTA = ['freezing_level_height', 'snowfall_height', 'snow_depth', 'visibility', 'lifted_index', 'uv_index', 'lightning_potential'];
  const LIVELLI_NORMALI = [850, 700, 500].flatMap(p => ['temperature_' + p + 'hPa', 'geopotential_height_' + p + 'hPa']);
  const LIVELLI_ESPOSTI = [850, 700, 600, 500].flatMap(p => ['temperature_' + p + 'hPa', 'geopotential_height_' + p + 'hPa', 'wind_speed_' + p + 'hPa']);
  const DATI_STORICO = ['temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'sunshine_duration', 'wind_speed_10m_max', 'wind_gusts_10m_max', 'sunrise', 'sunset'];

  const URL_ENSEMBLE = 'https://ensemble-api.open-meteo.com/v1/ensemble';
  const URL_MARE = 'https://marine-api.open-meteo.com/v1/marine';
  const URL_VALANGHE = data => 'https://static.avalanche.report/eaws_bulletins/' + data + '/' + data + '.ratings.json';
  const LINK_VALANGHE = 'https://avalanches.org';
  const NOMI_VALANGHE = { 1: 'debole', 2: 'moderato', 3: 'marcato', 4: 'forte', 5: 'molto forte' };
  const ULTIMO_DETTAGLIATO = 2; // dopodomani: oltre, solo valori giornalieri (l'ora esatta è poco sicura)
  const TIPI = { R: 'capoluogo di regione', P: 'capoluogo di provincia', M: 'meta', C: 'città', K: 'cima', S: 'passo', G: 'località', X: 'punto scelto' };

  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const unico = lista => { const visti = new Set(); return lista.filter(m => !visti.has(m[0]) && visti.add(m[0])); };
  const ROSA = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const dirTesto = d => ok(d) ? ROSA[Math.round(d / 45) % 8] : '';

  // Scenari (ensemble) dal 9/12/2026: ECMWF (51), ICON (40), GFS (31); sulle Alpi anche ICON-D2 (20, circa 2 giorni) e ICON
  // svizzero 2 km (21, circa 5 giorni), più precisi in montagna (PIANO, "Montagna", punto 7). Costo misurato: 32,6 con tutti e 5.
  const ENSEMBLE = ['ecmwf_ifs025', 'icon_seamless', 'gfs_seamless'];
  const ENSEMBLE_ALPI = ['icon_d2', 'meteoswiss_icon_ch2'];
  const NOMI_ENSEMBLE = [['ecmwf', 'ECMWF'], ['icon_d2', 'ICON-D2'], ['meteoswiss', 'ICON svizzero'], ['icon', 'ICON'], ['ncep_gefs', 'GFS'], ['gfs', 'GFS']];
  const sulleAlpi = l => l.la >= 43.5 && l.la <= 48.5 && l.lo >= 5 && l.lo <= 17;
  const modelliEnsemble = l => ENSEMBLE.concat(sulleAlpi(l) ? ENSEMBLE_ALPI : []);
  const nomeEnsemble = k => (NOMI_ENSEMBLE.find(([x]) => k.startsWith(x)) || [, k])[1];

  const inCorso = new Map(); // chiave -> promessa (per non scaricare due volte)
  function chiave(l) { return 'scheda7:' + l.la + ',' + l.lo + ',' + (l.q ?? '') + (l.e ? ':e' : ''); }

  function eMontagna(l, quota) {
    return (typeof quota === 'number' && quota >= 1500) || l.t === 'K' || l.t === 'S' || ['montagna', 'rifugio', 'cima', 'passo'].includes(l.s);
  }

  // ------------------------------------------------ scaricamento
  // Restituisce i dati della scheda {ora, r, posto, quota, errori, corretta, storico, mare}.
  // Se non si riesce a scaricare (niente rete) restituisce l'ultima scheda salvata con vecchio: true.
  async function scarica(l) {
    const k = chiave(l);
    if (inCorso.has(k)) return inCorso.get(k);
    const p = (async () => {
      const m = await MR.meteo.leggiMemoria(k);
      // le soglie dell'affidabilità possono cambiare dopo il salvataggio (pagella del mattino): il livello si rifà dallo scarto
      if (m && m.r && m.r.giorni) for (const g of m.r.giorni) if ('scartoFam' in g) {
        g.scarto = MR.previsione.scartoGiorno(g.scartoFam, g.scartoEns);
        g.affidabilita = MR.previsione.livelloAffidabilita(g.scarto);
      }
      if (m && Date.now() - m.ora < MR.meteo.VALIDITA_MS) return m;
      try { return await scaricaNuova(l); } catch (e) {
        if (m) return Object.assign({}, m, { vecchio: true, motivo: e.message, r: MR.meteo.riallinea(m.r) });
        throw e;
      }
    })().finally(() => inCorso.delete(k));
    inCorso.set(k, p);
    return p;
  }
  async function scaricaNuova(l) {
    let posto = null;
    try { posto = await MR.quota.tipoPosto(l); } catch (e) { /* senza tipo di posto si va avanti */ }
    const quota = typeof l.q === 'number' ? l.q : (posto ? posto.quota : null);
    const base = { latitude: l.la, longitude: l.lo, past_days: MR.meteo.GIORNI_PASSATI, forecast_days: MR.meteo.GIORNI_FUTURI, timezone: 'auto' };
    if (typeof quota === 'number') base.elevation = quota;
    const prev = (modelli, dati) => MR.meteo.richiesta(MR.meteo.URL_PREVISIONI,
      Object.assign({}, base, { hourly: dati.join(','), models: modelli.map(x => x[0]).join(',') }), Math.max(1, modelli.length * dati.length / 10));
    const livelli = l.e ? LIVELLI_ESPOSTI : LIVELLI_NORMALI;
    const mt = modelliPer(l);
    const compiti = {
      tutti: prev(mt, DATI_TUTTI),
      rappr: prev(RAPPRESENTANTI, DATI_RAPPR),
      quota: prev(QUOTA_MODELLI, DATI_QUOTA),
      livelli: prev(RAPPRESENTANTI, livelli),
      ensemble: MR.meteo.richiesta(URL_ENSEMBLE, Object.assign({}, base, { past_days: 0, hourly: 'temperature_2m,precipitation', models: modelliEnsemble(l).join(',') }),
        sulleAlpi(l) ? 33 : 25),
      pagella: MR.correzione.pagella(l, quota, mt),
      storico: MR.meteo.richiesta(MR.meteo.URL_PREVISIONI, { latitude: l.la, longitude: l.lo, past_days: 31, forecast_days: MR.meteo.GIORNI_FUTURI,
        timezone: 'auto', daily: DATI_STORICO.join(','), ...(typeof quota === 'number' ? { elevation: quota } : {}) }, 1),
    };
    if ((posto && posto.mare) || l.s === 'mare') {
      // il mare si chiede nel punto di mare più vicino tra quelli intorno al posto
      let mla = l.la, mlo = l.lo;
      if (posto && posto.mare) {
        const giro = MR.quota.puntiIntorno(l.la, l.lo);
        const i = posto.quote.findIndex((q, k) => k > 0 && q === 0);
        if (i > 0) { mla = giro[i][0]; mlo = giro[i][1]; }
      }
      compiti.mare = MR.meteo.richiesta(URL_MARE, { latitude: mla, longitude: mlo, hourly: 'wave_height,sea_surface_temperature',
        past_days: MR.meteo.GIORNI_PASSATI, forecast_days: MR.meteo.GIORNI_FUTURI, timezone: 'auto' }, 1);
    }
    const nomi = Object.keys(compiti);
    const esiti = await Promise.allSettled(nomi.map(k => compiti[k]));
    const ris = {}, errori = [];
    nomi.forEach((k, i) => { if (esiti[i].status === 'fulfilled') ris[k] = esiti[i].value; else errori.push(k + ': ' + esiti[i].reason.message); });
    if (!ris.tutti) throw esiti[0].reason;
    // unisco le risposte orarie (stessi orari)
    const unita = Object.assign({}, ris.tutti, { hourly: Object.assign({}, ris.tutti.hourly) });
    for (const k of ['rappr', 'quota', 'livelli']) if (ris[k]) Object.assign(unita.hourly, ris[k].hourly);
    const modelli = unico(modelliPer(l).concat(RAPPRESENTANTI, QUOTA_MODELLI));
    const punto = Object.assign({}, l, { q: quota ?? l.q });
    const r = MR.previsione.riassumi(unita, punto, modelli, { dettaglio: true, ensemble: ris.ensemble });
    const v = {
      ora: Date.now(), scaricata: Date.now(), r, posto, quota, errori, corretta: correzione(ris.pagella || null, unita.hourly, r),
      storico: ris.storico ? ris.storico.daily : null,
      mare: ris.mare ? ris.mare.hourly : null,
    };
    ricalcolaFinestre(v);
    // se qualche parte non è arrivata, la scheda si riscarica dopo 2 minuti invece che dopo un'ora
    if (errori.length) v.ora = Date.now() - MR.meteo.VALIDITA_MS + 2 * 60 * 1000;
    MR.meteo.scriviMemoria(chiave(l), v);
    // la vista d'insieme (regioni, elenchi) riceve la stessa media, senza i dati orari
    const perMappa = Object.assign({}, r);
    delete perMappa.ore; delete perMappa.tempi; delete perMappa.famiglieOrarie; delete perMappa.modelli;
    const vm = MR.meteo.salvaPerMappa(l, perMappa);
    document.dispatchEvent(new CustomEvent('mr-scheda', { detail: { luogo: l, v: vm } }));
    return v;
  }

  // Fase 4: temperatura corretta ora per ora, minima e massima corrette a parte, medie delle fasce.
  // Un valore null vuol dire che lì la correzione non batte la media: si usa la media.
  function correzione(p, hourly, r) {
    if (!p) return null;
    const oggi = (r.giorni.find(g => g.rel === 0) || {}).data;
    const T = oggi ? MR.correzione.applica(p, hourly, oggi) : null;
    const est = oggi ? MR.correzione.estremi(p, hourly, oggi) : null;
    const giorni = {};
    r.giorni.filter(g => g.rel >= 0).forEach(g => {
      const idx = r.tempi.map((t, i) => t.startsWith(g.data) ? i : -1).filter(i => i >= 0);
      const v = T ? idx.map(i => T[i]).filter(ok) : [];
      const fasce = v.length >= 20 ? MR.previsione.FASCE.map(f => { const a = idx.slice(f.da, f.a).map(i => T[i]).filter(ok); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }) : null;
      const e = est && est[g.data];
      if (!fasce && !(e && (ok(e.tmin) || ok(e.tmax)))) return;
      giorni[g.data] = { tmin: e && ok(e.tmin) ? e.tmin : null, tmax: e && ok(e.tmax) ? e.tmax : null, fasce };
    });
    return { pagella: p, T, giorni };
  }

  // La correzione vale davvero solo se ha imparato da una stazione vera: senza stazione impara dai dati
  // del servizio stesso (cioè da un altro modello), quindi non va mostrata come valore "vero".
  function conStazione(v) {
    const p = v.corretta && v.corretta.pagella;
    return !!(p && (p.usa || p.usaMin || p.usaMax) && p.riferimento && p.riferimento.tipo === 'stazione' && v.corretta.giorni);
  }
  // Minima e massima imparate da misure vere: dalla stazione dell'ora per ora, o dalla minima e massima
  // pubblicate da una stazione vicina (Arpa Piemonte) anche quando l'ora per ora usa il ripiego.
  function estremiVeri(v) {
    const p = v.corretta && v.corretta.pagella;
    return !!(p && p.riferimento && v.corretta.giorni && ((p.riferimento.tipo === 'stazione' && (p.usa || p.usaMin || p.usaMax)) ||
      (p.riferimento.estremi && (p.usaMin || p.usaMax))));
  }
  const stazioneEstremi = p => (p.riferimento.estremi || p.riferimento).nome;
  // Valore corretto del giorno: {tmin, tmax, stazione, uguale} oppure null (si usa la media).
  // uguale: arrotondato è identico alla media, quindi basta mostrare un valore solo.
  function valoreCorretto(v, g) {
    const dc = estremiVeri(v) && g.rel >= 0 ? v.corretta.giorni[g.data] : null;
    if (!dc) return null;
    const tmin = dc.tmin ?? g.tmin, tmax = dc.tmax ?? g.tmax;
    const uguale = Math.round(tmax) === Math.round(g.tmax) && Math.round(tmin) === Math.round(g.tmin);
    return { tmin, tmax, stazione: stazioneEstremi(v.corretta.pagella), daStazione: v.corretta.pagella.riferimento.tipo === 'stazione', uguale };
  }
  // Quanto ha sbagliato davvero, nei giorni scorsi, quello che si mostra (minima e massima),
  // con l'anticipo giusto: oggi e domani previsioni fatte il giorno prima, dopo quelle fatte 2 giorni prima.
  // Restituisce {giorni, anticipo, min:{corretta, semplice, usata}, max:{…}} oppure {ora:{corretta, semplice, usata}} oppure null.
  function erroriProvati(v, g) {
    const p = v.corretta && v.corretta.pagella;
    if (!p) return null;
    const vt = (g.rel >= 2 && p.voto2 && p.voto2.min) ? p.voto2 : p.voto;
    if (!vt) return null;
    if (!vt.min || !vt.max) return vt.ora ? { ora: { corretta: vt.ora.corretta, semplice: vt.ora.semplice, usata: !!p.usa } } : null;
    return { giorni: vt.min.n, anticipo: vt === p.voto2 ? 2 : 1, lontano: g.rel >= 3,
      min: { corretta: vt.min.corretta, semplice: vt.min.semplice, usata: !!p.usaMin },
      max: { corretta: vt.max.corretta, semplice: vt.max.semplice, usata: !!p.usaMax } };
  }
  // temperatura corretta media di una fascia del giorno (null = resta la media)
  function fasciaCorretta(v, g, nomeFascia) {
    const d = conStazione(v) && v.corretta.giorni[g.data];
    if (!d || !d.fasce) return null;
    const val = d.fasce[MR.previsione.FASCE.findIndex(x => x.nome === nomeFascia)];
    return ok(val) ? val : null;
  }

  // ------------------------------------------------ ore
  // fuso del posto in millisecondi (i tempi dei dati sono già in ora locale del posto)
  function orarioPosto(v) { return ((v.r && v.r.utcOffset) || 0) * 1000; }
  // indici delle ore di un giorno ('AAAA-MM-GG')
  function indiciGiorno(v, data) { return v.r.tempi.map((t, i) => t.startsWith(data) ? i : -1).filter(i => i >= 0); }
  // indice dell'ora attuale del posto (o -1)
  function indiceAdesso(v) {
    const s = new Date(Date.now() + orarioPosto(v)).toISOString().slice(0, 13);
    return v.r.tempi.findIndex(t => t.slice(0, 13) === s);
  }
  // buio prima dell'alba e dopo il tramonto del posto (se non si sa: dalle 18 alle 7). Restituisce h => true/false.
  function eBuio(v, g) {
    let su = 7, giu = 18;
    const s = v.storico, i = s && s.sunrise ? s.time.indexOf(g.data) : -1;
    if (i >= 0 && s.sunrise[i] && s.sunset[i]) {
      const ore = t => +t.slice(11, 13) + +t.slice(14, 16) / 60;
      su = ore(s.sunrise[i]); giu = ore(s.sunset[i]);
    }
    return h => h + 0.5 < su || h + 0.5 > giu;
  }
  // Finestre di bel tempo solo tra alba e tramonto (7/12/2026 sera): ricalcola le finestre di ogni giorno che le ha,
  // con le soglie attuali (MR.previsione.SOGLIE_FINESTRA). Si chiama dopo lo scarico e quando cambiano le soglie.
  function ricalcolaFinestre(v) {
    if (!v || !v.r || !v.r.giorni || !v.r.ore || !v.r.tempi) return v;
    for (const g of v.r.giorni) {
      if (!g.finestre) continue;
      const idx = indiciGiorno(v, g.data);
      if (idx.length) Object.assign(g, MR.previsione.finestreGiorno(v.r.ore, idx, null, (h => !eBuio(v, g)(h))));
    }
    return v;
  }
  function alba(v, g) {
    if (!v.storico || !v.storico.sunrise) return null;
    const i = v.storico.time.indexOf(g.data);
    if (i < 0) return null;
    return { alba: v.storico.sunrise[i].slice(11), tramonto: v.storico.sunset[i].slice(11) };
  }
  // Una riga dell'ora per ora, con il simbolo già scelto. o = v.r.ore[i].
  // Campi: T media, Tc corretta, TA percepita, P mm, prob %, V vento, DIR, R raffiche, C nuvole, UR umidità, NEVE cm, ZT zero termico.
  // F = ora buona per stare fuori (finestra di bel tempo), FX = cosa non va ('pioggia', 'temporali', 'vento', 'visibilita'),
  // TS = rischio temporali % (quota di famiglie di modelli col temporale), VIS = visibilità in metri (7/12/2026).
  function ora(v, i, g) {
    const o = v.r.ore[i], h = +v.r.tempi[i].slice(11, 13);
    const prob = ok(o.eP) ? o.eP : ok(o.PP) ? o.PP : ok(o.PF) ? o.PF * 100 : null;
    const buio = g ? eBuio(v, g)(h) : false;
    const giudizio = MR.previsione.oraBuona(o);
    // dal 7/12/2026 sera le ore di buio non sono "in finestra" (la finestra va dall'alba al tramonto)
    if (buio && giudizio.buona) { giudizio.buona = false; giudizio.motivi = ['buio']; }
    return {
      tempo: v.r.tempi[i], h, simbolo: MR.previsione.simboloOra(o, prob), notte: buio,
      T: o.T, Tc: conStazione(v) && v.corretta.T ? v.corretta.T[i] : null, TA: o.TA, P: o.P, Pse: o.Pse, prob,
      V: o.V, DIR: o.DIR, dir: dirTesto(o.DIR), R: o.R, C: o.C, UR: o.UR, NEVE: o.NEVE, ZT: o.ZT,
      TS: ok(o.temporale) ? o.temporale * 100 : null, VIS: o.VIS, F: giudizio.buona, FX: giudizio.motivi,
    };
  }
  // tutte le ore di un giorno
  function orePerOra(v, g) { return indiciGiorno(v, g.data).map(i => ora(v, i, g)); }
  // adesso e le prossime n ore (di solito 12), solo per oggi
  function prossimeOre(v, n) {
    const i0 = indiceAdesso(v);
    if (i0 < 0) return [];
    const oggi = v.r.giorni.find(x => x.rel === 0);
    const fuori = [];
    for (let i = i0; i < Math.min(v.r.ore.length, i0 + (n || 12) + 1); i++) {
      const g = v.r.giorni.find(x => v.r.tempi[i].startsWith(x.data)) || oggi;
      fuori.push(ora(v, i, g));
    }
    return fuori;
  }

  // ------------------------------------------------ dati per la gita: valori e livello di attenzione
  // livello: '' normale · 'nota' da notare · 'attenzione' · 'allarme'. Le soglie sono quelle provate in Meteo Radar.
  function gita(l, v, g) {
    const righe = [];
    const riga = (k, nome, valori, nota, livello) => righe.push({ k, nome, valori, nota: nota || '', livello: livello || '' });
    // finestra di bel tempo (7/12/2026): solo da oggi in poi e solo nei giorni con l'ora per ora
    if (g.rel >= 0 && g.rel <= ULTIMO_DETTAGLIATO && g.finestre) {
      const hh = x => String(x).padStart(2, '0');
      const NOMI_MOTIVI = { pioggia: 'pioggia', temporali: 'temporali', vento: 'vento', visibilita: 'visibilità scarsa', buio: 'buio' };
      const m = g.finestraMigliore;
      riga('finestra', 'Finestra di bel tempo', { finestre: g.finestre, migliore: m, dopo: g.finestraDopo, oreBuone: g.oreBuone, soglie: MR.previsione.SOGLIE_FINESTRA },
        !m ? 'nessuna ora sotto tutte le soglie' : (m.ore === 24 ? 'tutto il giorno' : hh(m.da) + '–' + hh(m.a) + (g.finestraDopo.length ? ', poi ' + g.finestraDopo.map(x => NOMI_MOTIVI[x]).join(' e ') : '')),
        !m ? 'nota' : '');
    }
    if (ok(g.vMax)) {
      // soglie 20/40/60 per il vento medio, 50/70/90 per le raffiche (8/12/2026, scelta di Luca)
      const lv = g.vMax >= 60 ? ['molto forte', 'allarme'] : g.vMax >= 40 ? ['forte', 'attenzione'] : g.vMax >= 20 ? ['moderato', 'nota'] : ['debole', ''];
      const ore = v.r.ore, idx = indiciGiorno(v, g.data);
      const iMax = idx.reduce((a, i) => (ore[i].V ?? -1) > (ore[a].V ?? -1) ? i : a, idx[0]);
      riga('vento', 'Vento' + (l.e ? ' in quota' : ''), { max: g.vMax, dir: dirTesto(ore[iMax].DIR), giudizio: lv[0], raffiche: g.rMax },
        g.rMax >= 90 ? 'raffiche molto forti, sconsigliato andare in quota' : g.rMax >= 70 ? 'raffiche pericolose su creste e passi' : g.rMax >= 50 ? 'raffiche fastidiose, attenzione in cresta' : '', lv[1]);
    }
    if (ok(g.taMin)) {
      let nota = '', lv = '';
      if (g.taMin < -25) { nota = 'rischio di congelamento in pochi minuti: coprire viso e mani'; lv = 'allarme'; }
      else if (g.taMin < -15) { nota = 'molto freddo: coprire viso e mani'; lv = 'attenzione'; }
      else if (g.taMax > 32) { nota = 'caldo afoso: evitare le ore centrali'; lv = 'attenzione'; }
      riga('percepita', 'Temperatura percepita', { min: g.taMin, max: g.taMax, colVentoInQuota: !!l.e }, nota, lv);
    }
    if (g.rel >= 0 && ok(g.probTemporale)) {
      const lv = g.probTemporale >= 60 ? ['molto probabili', 'allarme'] : g.probTemporale >= 40 ? ['probabili', 'attenzione'] : g.probTemporale >= 20 ? ['possibili', 'nota'] : ['poco probabili', ''];
      riga('temporali', 'Temporali', { prob: g.probTemporale, giudizio: lv[0], cape: g.capeMax, fulmini: ok(g.fulMax) && g.fulMax > 0, da: g.temporaliDa, picco: g.temporaliPicco },
        [ok(g.temporaliDa) ? 'rischio dalle ' + String(g.temporaliDa).padStart(2, '0') + ':00' + (ok(g.temporaliPicco) && g.temporaliPicco !== g.temporaliDa ? ', più alto verso le ' + String(g.temporaliPicco).padStart(2, '0') + ':00' : '') : '',
          ok(g.capeMax) && g.capeMax > 1000 ? 'molta energia in aria (CAPE ' + Math.round(g.capeMax) + '): possibili temporali forti' : '',
          ok(g.fulMax) && g.fulMax > 0 ? 'possibili fulmini secondo ICON' : ''].filter(Boolean).join(' · '), lv[1]);
    }
    if (ok(g.ztMin)) riga('zero', 'Zero termico', { min: g.ztMin, max: g.ztMax }, ok(v.quota) && g.ztMin < v.quota ? 'sotto la quota del posto: si gela' : '');
    if (g.neveCm > 0.5 || ok(g.qnMin)) riga('neve', 'Neve', { frescaCm: g.neveCm, quotaNeve: g.mm > 0.5 ? g.qnMin : null, mantoCm: ok(g.manto) && g.manto > 0.02 ? Math.round(g.manto * 100) : null });
    if (g.rigelo) riga('rigelo', 'Rigelo', { si: true }, 'sopra zero di giorno e sotto zero di notte: ghiaccio su strade e sentieri', 'nota');
    else if (g.gelo) riga('gelo', 'Gelo', { tuttoIlGiorno: true });
    if (ok(g.visMin)) riga('visibilita', 'Visibilità minima (8–20)', { metri: g.visMin, buona: g.visMin >= 10000 }, g.visMin < 1000 ? 'nebbia' : '', g.visMin < 1000 ? 'nota' : '');
    if (ok(g.sole)) riga('sole', 'Ore di sole', { ore: g.sole, luce: alba(v, g) });
    if (ok(g.uvMax) && g.uvMax >= 3) riga('uv', 'Indice UV', { max: g.uvMax }, g.uvMax >= 6 ? 'alto: crema e occhiali' : 'moderato', g.uvMax >= 6 ? 'nota' : '');
    if (v.mare) {
      const idx = v.mare.time.map((t, i) => t.startsWith(g.data) ? i : -1).filter(i => i >= 0);
      const onde = idx.map(i => v.mare.wave_height[i]).filter(ok), acqua = idx.map(i => v.mare.sea_surface_temperature[i]).filter(ok);
      if (onde.length) riga('mare', 'Mare', { ondeMax: Math.max(...onde), acqua: acqua.length ? acqua.reduce((a, b) => a + b, 0) / acqua.length : null }, '', Math.max(...onde) >= 2 ? 'attenzione' : '');
    }
    return righe;
  }

  // ------------------------------------------------ valanghe (bollettino EAWS)
  // grado massimo per zona di un giorno ('AAAA-MM-GG'), solo zone italiane; in memoria per 3 ore
  async function valanghe(data) {
    const k = 'valanghe1:' + data;
    const m = await MR.meteo.leggiMemoria(k);
    if (m && Date.now() - m.ora < 3 * 3600 * 1000) return m.v;
    const r = await fetch(URL_VALANGHE(data));
    if (!r.ok) throw new Error('bollettino non disponibile');
    const j = await r.json();
    const v = {};
    for (const [z, g] of Object.entries(j.maxDangerRatings || {})) if (z.startsWith('IT') && !z.includes(':')) v[z] = g;
    MR.meteo.scriviMemoria(k, { ora: Date.now(), v });
    return v;
  }
  // Pericolo valanghe del posto per il giorno g (solo oggi e domani, solo in montagna).
  // Restituisce null (non serve), {link} (all'estero: solo il collegamento), {zona, grado:null} (nessun bollettino),
  // oppure {zona, grado, nome, link}.
  async function valanghePosto(l, v, g) {
    if (!eMontagna(l, v.quota)) return null;
    const zona = MR.zoneValanghe && MR.zoneValanghe.IT && MR.zoneValanghe.IT[l.n + '|' + l.r];
    if (!zona) return l.paese && l.paese !== 'IT' ? { link: LINK_VALANGHE } : null;
    if (g.rel !== 0 && g.rel !== 1) return null;
    const b = await valanghe(g.data);
    const grado = b[zona] || null;
    return { zona, grado, nome: grado ? NOMI_VALANGHE[grado] : null, link: LINK_VALANGHE };
  }

  // ------------------------------------------------ stazione vicina: misure vere dei giorni passati
  // Restituisce null (nessuna stazione) oppure {stazione, descrizione, km, quota, usataPerCorreggere, motivo, giorni:[{data, misurata:{tmin,tmax,mm}, ricostruita:{tmin,tmax,mm}}]}
  async function stazione(l, v) {
    const giorniPassati = v.r.giorni.filter(g => g.rel < 0 && g.rel >= -4);
    const O = MR.osservazioni;
    const m = await O.misure(l, v.quota, giorniPassati.map(g => g.data));
    if (!m) return null;
    const s = m.stazione;
    const usata = O.correggeCon(s, v.quota);
    const motivo = usata ? 'la correzione impara proprio da queste differenze'
      : (O.FONTI[s.f] || {}).correzione === false ? 'questa rete per ora non corregge la previsione'
      : 'troppo lontana: la correzione usa una stazione solo entro ' + O.limiteKm(s) + ' km e ' + O.CORREZIONE_DISLIVELLO_MAX + ' m di dislivello';
    return {
      stazione: s.n, descrizione: O.descrivi(s), km: s.km, quota: s.q, usataPerCorreggere: usata, motivo, reti: O.retiAccese(),
      giorni: giorniPassati.map(g => { const o = m.giorni[g.data] || {}; return { data: g.data, rel: g.rel,
        misurata: { tmin: o.tmin ?? null, tmax: o.tmax ?? null, mm: o.mm ?? null }, ricostruita: { tmin: g.tmin, tmax: g.tmax, mm: g.mm } }; }),
    };
  }

  // ------------------------------------------------ com'è andata (ultimi 3, 7, 14, 30 giorni, ricostruzione del servizio)
  function storico(v) {
    const s = v.storico;
    if (!s) return null;
    const oggi = v.r.giorni.find(g => g.rel === 0);
    const fine = oggi ? s.time.indexOf(oggi.data) : -1;
    if (fine < 1) return null;
    const periodo = n => {
      const idx = [];
      for (let i = Math.max(0, fine - n); i < fine; i++) idx.push(i);
      const col = k => idx.map(i => s[k][i]).filter(ok);
      const somma = a => a.reduce((x, y) => x + y, 0);
      const med = a => a.length ? somma(a) / a.length : null;
      return { giorni: n, giorniPioggia: col('precipitation_sum').filter(x => x >= 1).length, mm: somma(col('precipitation_sum')),
        oreSole: somma(col('sunshine_duration')) / 3600, mediaMin: med(col('temperature_2m_min')), mediaMax: med(col('temperature_2m_max')),
        rafficaMax: col('wind_gusts_10m_max').length ? Math.max(...col('wind_gusts_10m_max')) : null };
    };
    const serie = { tempi: s.time.slice(Math.max(0, fine - 30), fine) };
    for (const k of ['temperature_2m_max', 'temperature_2m_min', 'precipitation_sum']) serie[k] = s[k].slice(Math.max(0, fine - 30), fine);
    return { periodi: [3, 7, 14, 30].map(periodo), ultimi30: serie };
  }

  // ------------------------------------------------ minime e massime per famiglia e pagella dei modelli
  function famiglie(g) { return g.famiglie.map(f => ({ nome: f.nome, modelli: f.modelli, min: f.min, max: f.max, completa: f.completa })); }
  function modelliInUso(v) {
    const r = v.r;
    return { quanti: r.modelli.filter(m => m.T).length, famiglie: r.famiglieInUso, ensemble: r.ensemble || 0,
      ensembleNomi: (r.ensembleSistemi || []).map(nomeEnsemble), regole: r.regole || null,
      nomi: r.modelli.filter(m => m.T).map(m => NOMI_MODELLI[m.id] || m.id) };
  }

  // ------------------------------------------------ tutto insieme, per un giorno
  // Comodo per l'interfaccia: un oggetto solo con tutto quello che serve per mostrare un giorno di un posto.
  // Valanghe e stazione arrivano dopo (sono richieste a parte): vedi valanghePosto() e stazione().
  function giorno(l, v, rel) {
    const r = v.r;
    const g = r.giorni.find(x => x.rel === rel) || r.giorni.find(x => x.rel === 0);
    const dettagliato = g.rel <= ULTIMO_DETTAGLIATO;
    const adesso = g.rel === 0 ? prossimeOre(v, 12) : [];
    return {
      luogo: l, tipo: TIPI[l.t] || 'posto', quota: v.quota, posto: v.posto, montagna: eMontagna(l, v.quota),
      vecchio: !!v.vecchio, scaricata: v.scaricata || v.ora, errori: v.errori || [],
      giorno: g, giornata: g.giornata, voto: g.giornata.voto,
      corretto: valoreCorretto(v, g), errori_provati: erroriProvati(v, g),
      fasce: dettagliato ? g.fasce.map(f => Object.assign({}, f, { corretta: fasciaCorretta(v, g, f.nome) })) : [],
      adesso: adesso[0] || null, prossime12: adesso,
      ore: orePerOra(v, g), gita: gita(l, v, g), luce: alba(v, g),
      giorni: r.giorni.map(x => ({ rel: x.rel, data: x.data, tmin: x.tmin, tmax: x.tmax, mm: x.mm, prob1mm: x.prob1mm, simbolo: x.simbolo || x.giornata.simbolo, fasce: (x.fasce || []).map(f => f.simbolo), voto: x.giornata.voto, motivi: x.giornata.motivi, affidabilita: x.affidabilita, scarto: x.scarto })),
      famiglie: famiglie(g), modelli: modelliInUso(v), storico: storico(v), mare: !!v.mare,
      pagella: v.corretta ? v.corretta.pagella : null,
    };
  }

  return {
    scarica, ricalcolaFinestre, giorno, valanghe, valanghePosto, stazione, storico, gita, orePerOra, prossimeOre, ora, indiceAdesso, indiciGiorno,
    eBuio, alba, eMontagna, conStazione, estremiVeri, valoreCorretto, erroriProvati, fasciaCorretta, famiglie, modelliInUso, orarioPosto,
    modelliPer, MODELLI_TUTTI, RAPPRESENTANTI, QUOTA_MODELLI, NOMI_MODELLI, NOMI_VALANGHE, ULTIMO_DETTAGLIATO, TIPI,
  };
})();
