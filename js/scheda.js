// Scheda dettagliata di un luogo: media di tutti i modelli per famiglie, ensemble, storico,
// stazione vicina, grafici e "dati per la gita".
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

  const DATI_TUTTI = ['temperature_2m', 'apparent_temperature', 'precipitation', 'wind_speed_10m', 'wind_gusts_10m', 'cloud_cover'];
  const DATI_RAPPR = ['weather_code', 'snowfall', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'wind_direction_10m',
    'sunshine_duration', 'relative_humidity_2m', 'precipitation_probability', 'cape'];
  const DATI_QUOTA = ['freezing_level_height', 'snowfall_height', 'snow_depth', 'visibility', 'lifted_index', 'uv_index', 'lightning_potential'];
  const LIVELLI_NORMALI = [850, 700, 500].flatMap(p => ['temperature_' + p + 'hPa', 'geopotential_height_' + p + 'hPa']);
  const LIVELLI_ESPOSTI = [850, 700, 600, 500].flatMap(p => ['temperature_' + p + 'hPa', 'geopotential_height_' + p + 'hPa', 'wind_speed_' + p + 'hPa']);
  const DATI_STORICO = ['temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'sunshine_duration', 'wind_speed_10m_max', 'wind_gusts_10m_max', 'sunrise', 'sunset'];

  const URL_ENSEMBLE = 'https://ensemble-api.open-meteo.com/v1/ensemble';
  const URL_MARE = 'https://marine-api.open-meteo.com/v1/marine';
  const NOMI_VALANGHE = { 1: 'debole', 2: 'moderato', 3: 'marcato', 4: 'forte', 5: 'molto forte' };
  const ULTIMO_DETTAGLIATO = 2;
  const SETT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const num = (v, d) => ok(v) ? v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
  const gradi = v => ok(v) ? Math.round(v) + '°' : '–';
  const pct = v => ok(v) ? Math.round(v) + '%' : '–';
  const metri = v => ok(v) ? (Math.round(v / 50) * 50).toLocaleString('it-IT') + ' m' : '–';
  const kmh = v => ok(v) ? Math.round(v) + ' km/h' : '–';
  const ROSA = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const dirTesto = d => ok(d) ? ROSA[Math.round(d / 45) % 8] : '';
  const unico = lista => { const visti = new Set(); return lista.filter(m => !visti.has(m[0]) && visti.add(m[0])); };

  const inCorso = new Map();   // chiave -> promessa (per non scaricare due volte)
  const pronte = new Map();    // chiave -> dati della scheda
  let aperta = null;           // { luogo, ctx }

  function chiave(l) { return 'scheda5:' + l.la + ',' + l.lo + ',' + (l.q ?? '') + (l.e ? ':e' : ''); }

  function eMontagna(l, quota) {
    return (typeof quota === 'number' && quota >= 1500) || l.t === 'K' || l.t === 'S' || ['montagna', 'rifugio', 'cima', 'passo'].includes(l.s);
  }

  // ------------------------------------------------ scaricamento
  // se non si riesce a scaricare (niente rete) si mostra l'ultima scheda salvata, con la sua data
  async function scarica(l) {
    const m = await MR.meteo.leggiMemoria(chiave(l));
    if (m && Date.now() - m.ora < MR.meteo.VALIDITA_MS) return m;
    try { return await scaricaNuova(l); } catch (e) {
      if (m) return Object.assign({}, m, { vecchio: true, motivo: e.message, r: MR.meteo.riallinea(m.r) });
      throw e;
    }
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
      ensemble: MR.meteo.richiesta(URL_ENSEMBLE, Object.assign({}, base, { past_days: 0, hourly: 'temperature_2m,precipitation', models: 'ecmwf_ifs025' }), 10.2),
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
    // se qualche parte non è arrivata, la scheda si riscarica dopo 2 minuti invece che dopo un'ora
    if (errori.length) v.ora = Date.now() - MR.meteo.VALIDITA_MS + 2 * 60 * 1000;
    MR.meteo.scriviMemoria(chiave(l), v);
    // la mappa riceve la stessa media (senza i dati orari, che servono solo qui)
    const perMappa = Object.assign({}, r);
    delete perMappa.ore; delete perMappa.tempi; delete perMappa.famiglieOrarie; delete perMappa.modelli;
    const vm = MR.meteo.salvaPerMappa(l, perMappa);
    document.dispatchEvent(new CustomEvent('mr-scheda', { detail: { luogo: l, v: vm } }));
    return v;
  }

  // Fase 4: temperatura corretta ora per ora, minima e massima corrette a parte, medie delle fasce.
  // Un valore null vuol dire che lì la correzione non batte la media: si mostra la media.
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

  // Bollettino valanghe EAWS: grado massimo per zona, per oggi e domani.
  async function valanghe(data) {
    const k = 'valanghe1:' + data;
    const m = await MR.meteo.leggiMemoria(k);
    if (m && Date.now() - m.ora < 3 * 3600 * 1000) return m.v;
    const r = await fetch('https://static.avalanche.report/eaws_bulletins/' + data + '/' + data + '.ratings.json');
    if (!r.ok) throw new Error('bollettino non disponibile');
    const j = await r.json();
    const v = {};
    for (const [z, g] of Object.entries(j.maxDangerRatings || {})) if (z.startsWith('IT') && !z.includes(':')) v[z] = g;
    MR.meteo.scriviMemoria(k, { ora: Date.now(), v });
    return v;
  }

  // ------------------------------------------------ apertura
  async function apri(l, ctx) {
    aperta = { luogo: l, ctx, v: null };
    const p = $('pannello');
    p.className = 'scheda aperta';
    p.scrollTop = 0;
    const k = chiave(l);
    const pronta = pronte.get(k);
    if (pronta && Date.now() - pronta.ora < MR.meteo.VALIDITA_MS) {
      aperta.v = pronta;
      disegna(l, ctx, pronta);
      aggiungiExtra(l, pronta); // stazione e valanghe anche quando la scheda è già in memoria
      return;
    }
    disegnaAttesa(l, ctx);
    if (!inCorso.has(k)) inCorso.set(k, scarica(l).finally(() => inCorso.delete(k)));
    try {
      const v = await inCorso.get(k);
      if (!v.vecchio) pronte.set(k, v);
      if (aperta && aperta.luogo === l) { aperta.v = v; disegna(l, aperta.ctx, v); aggiungiExtra(l, v); }
    } catch (e) {
      if (aperta && aperta.luogo === l) {
        $('scheda-corpo').innerHTML = '<p class="avviso-errore">Non riesco a scaricare la scheda: ' + esc(e.message) + '</p>';
      }
    }
  }
  function chiudi() { aperta = null; destroyGrafici(); $('pannello').onscroll = null; }

  function intestazione(l, ctx, v) {
    const TIPI = { R: 'capoluogo di regione', P: 'capoluogo di provincia', M: 'meta', C: 'città', K: 'cima', S: 'passo', G: 'località', X: 'punto scelto' };
    const quota = v ? v.quota : l.q;
    const nelConfronto = MR.confronto && MR.confronto.contiene(l);
    return '<div class="scheda-testa"><button type="button" class="maniglia" id="maniglia" aria-label="Apri o chiudi la scheda"></button>' +
      '<button type="button" class="link" id="torna">‹ ' + esc(ctx.regione || l.r) + '</button>' +
      '<div class="riga-titolo"><h2>' + esc(l.n) + '</h2><span class="spazio"></span>' +
      '<button type="button" class="bottone-piccolo stella" id="stella" aria-pressed="' + (MR.preferiti && MR.preferiti.contiene(l)) + '">' +
      (MR.preferiti && MR.preferiti.contiene(l) ? '★ Preferito' : '☆ Preferiti') + '</button>' +
      '<button type="button" class="bottone-piccolo" id="al-confronto"' + (nelConfronto ? ' aria-pressed="true"' : '') + '>' +
      (nelConfronto ? '✓ Nel confronto' : '+ Confronta') + '</button></div>' +
      // linguette: portano subito alla parte che serve, senza scorrere a lungo
      (v ? '<nav class="linguette" aria-label="Parti della scheda">' + LINGUETTE.map(([k, t], i) =>
        '<button type="button" data-va="' + k + '"' + (i === 0 ? ' aria-current="true"' : '') + '>' + t + '</button>').join('') + '</nav>' : '') +
      '</div>' +
      // la riga con regione e quota scorre via: la parte fissa in alto resta piccola (conta sul telefono)
      '<p class="nota info-posto">' + esc(l.r || '') + (l.p ? ' · ' + esc(l.p) : '') + ' · ' + esc(TIPI[l.t] || 'posto') + (l.s && l.s !== TIPI[l.t] ? ' (' + esc(l.s) + ')' : '') +
      (typeof quota === 'number' ? ' · ' + Math.round(quota) + ' m' : '') + (v && v.posto ? ' · ' + esc(v.posto.tipo) : '') + '</p>';
  }
  const LINGUETTE = [['sez-riepilogo', 'Riepilogo'], ['ora-per-ora', 'Ora per ora'], ['sez-grafici', 'Grafici'], ['sez-andata', 'Com\'è andata']];
  // dove porta una linguetta: la sezione, o (se manca) la prima che c'è dopo
  const meta = k => $(k) || (k === 'sez-andata' ? $('sez-stazione') : null);
  function collegaLinguette() {
    const p = $('pannello'), bott = [...p.querySelectorAll('.linguette [data-va]')];
    if (!bott.length) return;
    const testa = p.querySelector('.scheda-testa');
    const segna = k => bott.forEach(b => b.setAttribute('aria-current', String(b.dataset.va === k)));
    bott.forEach(b => b.addEventListener('click', () => {
      const t = meta(b.dataset.va);
      if (!t) return;
      if (t.tagName === 'DETAILS') t.open = true;
      p.classList.add('aperta'); // sul telefono la scheda sale tutta
      const su = p.scrollTop + t.getBoundingClientRect().top - p.getBoundingClientRect().top - testa.offsetHeight - 6;
      p.scrollTo({ top: Math.max(0, su), behavior: 'smooth' });
      segna(b.dataset.va);
    }));
    // scorrendo, si accende la linguetta della parte che si sta guardando
    p.onscroll = () => {
      const lim = testa.getBoundingClientRect().bottom + 40;
      let k = LINGUETTE[0][0];
      for (const [id] of LINGUETTE) { const t = meta(id); if (t && t.getBoundingClientRect().top <= lim) k = id; }
      segna(k);
    };
  }
  function collegaTesta(l, ctx) {
    $('torna').addEventListener('click', () => { chiudi(); ctx.torna(); });
    $('maniglia').addEventListener('click', () => $('pannello').classList.toggle('aperta'));
    $('stella').addEventListener('click', () => {
      MR.preferiti.cambia(l);
      const dentro = MR.preferiti.contiene(l), b = $('stella');
      b.textContent = dentro ? '★ Preferito' : '☆ Preferiti';
      b.setAttribute('aria-pressed', String(dentro));
    });
    $('al-confronto').addEventListener('click', () => {
      if (!MR.confronto) return;
      MR.confronto.cambia(l);
      const b = $('al-confronto'), dentro = MR.confronto.contiene(l);
      b.textContent = dentro ? '✓ Nel confronto' : '+ Confronta';
      b.setAttribute('aria-pressed', String(dentro));
    });
  }

  function disegnaAttesa(l, ctx) {
    $('pannello').innerHTML = intestazione(l, ctx, null) +
      '<div id="scheda-corpo"><p class="nota"><span class="attesa piccola"></span> Scarico tutti i modelli e la pagella (circa 60 chiamate la prima volta, poi restano in memoria per un\'ora)…</p></div>';
    collegaTesta(l, ctx);
  }

  // ------------------------------------------------ disegno
  function etichetta(g) {
    if (g.rel === -1) return 'Ieri'; if (g.rel === 0) return 'Oggi'; if (g.rel === 1) return 'Domani'; if (g.rel === 2) return 'Dopodomani';
    const d = new Date(g.data + 'T12:00:00');
    return SETT[d.getDay()] + ' ' + d.getDate();
  }

  function disegna(l, ctx, v) {
    destroyGrafici();
    const r = v.r;
    const g = r.giorni.find(x => x.rel === ctx.rel) || r.giorni.find(x => x.rel === 0);
    const quota = v.quota;
    let h = intestazione(l, ctx, v) + '<div id="scheda-corpo">';
    if (v.vecchio) {
      const quando = new Date(v.scaricata || v.ora);
      h += '<p class="avviso-quota forte">Senza rete: questa è la scheda scaricata il ' + quando.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' }) +
        ' alle ' + quando.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) + '. Si aggiorna appena torna la rete.</p>';
    }
    // in cima, come nel mockup Editoriale (v38): adesso, prossime 12 ore, vento e voto
    h += adesso(l, v, g);
    // bollettino valanghe: in alto, appena arriva (lo riempie aggiungiExtra); con gli avvisi in una carta
    h += '<section class="sez-card sez-avvisi"><div id="valanghe-alto" class="valanghe-alto" hidden></div>' + avvisi(l, v, g) + '</section>';

    // due valori; se il valore corretto (con la stazione) è identico alla media ne basta uno
    const dc = estremiVeri(v) && g.rel >= 0 ? v.corretta.giorni[g.data] : null;
    const uguale = dc && gradi(dc.tmax ?? g.tmax) === gradi(g.tmax) && gradi(dc.tmin ?? g.tmin) === gradi(g.tmin);
    const p = v.corretta && v.corretta.pagella;
    // da qui la scheda è divisa in riquadri (<section class="sez-card">): solo impaginazione, i contenuti sono gli stessi
    h += '<section class="sez-card sez-sintesi"><h3 id="sez-riepilogo">' + esc(etichetta(g)) + (g.rel < 0 ? ' (giorno passato)' : '') + '</h3>' + riepilogo(g) +
      '<div class="due-valori' + (uguale ? ' uno' : '') + '">' +
      (uguale ? '' : riquadroCorretto(v, g)) +
      '<div class="valore"><span class="etichetta">Media dei modelli · come sulla mappa</span>' +
      '<span class="sintesi">' + MR.simboli.svg(g.giornata.simbolo, false, 40) + '<span><span class="grande">' + gradi(g.tmax) + '</span>' +
      '<span class="nota"> min ' + gradi(g.tmin) + '</span><br><span>' + MR.simboli.nomi[g.giornata.simbolo] + '</span></span></span>' +
      (uguale ? '<span class="nota">Controllata con la stazione ' + esc(stazioneEstremi(p)) + ': la correzione dà lo stesso valore. ' + testoErrori(p, g) + '</span>' : '') +
      '</div></div>';
    h += tessere(v, g) + '</section>';

    // tabella dei giorni, con la barretta colorata dalla minima alla massima
    const fila = r.giorni.filter(x => x.rel >= -4 && x.rel <= 7);
    const tutte = fila.flatMap(x => [x.tmin, x.tmax]).filter(ok);
    const basso = Math.min(...tutte), alto = Math.max(...tutte), largo = Math.max(1, alto - basso);
    const barretta = x => ok(x.tmin) && ok(x.tmax) ? '<span class="mm" aria-hidden="true"><i style="left:' + ((x.tmin - basso) / largo * 100).toFixed(1) + '%;width:' +
      ((x.tmax - x.tmin) / largo * 100).toFixed(1) + '%;background:linear-gradient(90deg,' + MR.temperatura.colore(x.tmin) + ',' + MR.temperatura.colore(x.tmax) + ')"></i></span>' : '';
    h += '<section class="sez-card sez-giorni"><div class="tab-giorni" role="group" aria-label="Scegli il giorno">' + fila.map(x =>
      '<button type="button" data-rel="' + x.rel + '" aria-pressed="' + (x.rel === g.rel) + '" class="' + (x.rel < 0 ? 'passato' : '') + '">' +
      '<span class="nome-g">' + (x.rel === 2
        ? '<span class="lungo-g">Dopodomani</span><span class="corto-g">' + esc(SETT[new Date(x.data + 'T12:00:00').getDay()] + ' ' + new Date(x.data + 'T12:00:00').getDate()) + '</span>'
        : esc(etichetta(x))) + '</span>' + MR.simboli.svg(x.giornata.simbolo, false, 24) +
      '<b>' + gradi(x.tmax) + '</b>' + barretta(x) + '<span class="nota">' + gradi(x.tmin) + '</span>' +
      '<span class="nota">' + (x.rel < 0 ? num(x.mm, 1) + ' mm' : pct(x.prob1mm ?? x.giornata.prob)) + '</span></button>').join('') + '</div>';

    // fasce del giorno
    if (g.rel <= ULTIMO_DETTAGLIATO) {
      h += '<div class="fasce">' + g.fasce.map(f => '<div><span>' + f.nome + '</span>' + MR.simboli.svg(f.simbolo, f.notte, 26) +
        '<b>' + gradi(f.tmedia) + '</b>' + fasciaCorretta(v, g, f) + '<span>' + (g.rel < 0 ? num(f.mm, 1) + ' mm' : pct(f.prob)) + '</span>' +
        (ok(f.vMax) ? '<span class="nota">' + kmh(f.vMax) + '</span>' : '') + '</div>').join('') + '</div>';
    }
    h += '</section><section class="sez-card sez-dettagli">' + oraPerOra(l, v, g);
    h += '<table class="dati"><tbody>' +
      (g.rel < 0 ? '<tr><th>Pioggia caduta (ricostruita)</th><td>' + num(g.mm, 1) + ' mm</td></tr>'
        : '<tr><th>Probabilità di almeno 1 mm nel giorno</th><td>' + pct(g.prob1mm) + '</td></tr>' +
          '<tr><th>Probabilità di pioggia 8–20</th><td>' + pct(g.giornata.prob) + (g.giornata.probFonte === 'ensemble' ? ' <span class="nota">(51 scenari ECMWF)</span>' : '') + '</td></tr>' +
          '<tr><th>Pioggia prevista</th><td>' + num(g.mm, 1) + ' mm</td></tr>') +
      '<tr><th>Voto bel tempo</th><td>' + (g.giornata.voto ?? '–') + '/10</td></tr>' +
      (g.rel < 0 ? '' : '<tr><th>Affidabilità</th><td><span class="bollino ' + (g.affidabilita || '') + '"></span>' + (g.affidabilita || '–') +
        (ok(g.scarto) ? ' (massime tra famiglie entro ' + num(g.scarto, 1) + '°)' : '') + '</td></tr>') +
      '</tbody></table>';

    h += gita(l, v, g) + '</section>';
    // grafici: di solito il giorno scelto (con un po' di prima e di dopo); a richiesta tutti i 12 giorni
    h += '<section class="sez-card sez-grafico sez-grafico-t"><div class="riga-grafico" id="sez-grafici"><h3>Temperatura ora per ora · <span class="unita">°C</span></h3><button type="button" class="bottone-piccolo" id="zoom-grafici" aria-pressed="' + tuttiIGiorni + '">' +
      (tuttiIGiorni ? 'Solo ' + esc(etichetta(g).toLowerCase()) : 'Tutti i 12 giorni') + '</button></div>' + barraLettura('t') + '<div id="grafico-t" class="grafico"></div>' +
      '<p class="nota">Linee grigie: una per famiglia di modelli · linea colorata: media (il colore segue la temperatura)' + (r.ensemble ? ' · fascia azzurra: dove cade l\'80% dei 51 scenari ECMWF' : '') +
      (conStazione(v) && v.corretta.T ? ' · linea verde tratteggiata: previsione corretta' : '') + ' · linea rossa: adesso' + (tuttiIGiorni ? ' · fondo giallo: ' + esc(etichetta(g).toLowerCase()) : '') + '.' +
      (l.e ? ' Posto esposto: temperatura nell\'aria libera alla quota del posto (la fascia azzurra è al suolo).' : '') + '</p></section>';
    h += '<section class="sez-card sez-grafico sez-grafico-p"><h3>Pioggia ora per ora · <span class="unita">mm e %</span></h3>' + barraLettura('p') + '<div id="grafico-p" class="grafico"></div>' +
      '<p class="nota">Barre: mm previsti (media, scala a sinistra) · linea arancione: probabilità che piova in quell\'ora (scenari ECMWF, scala a destra in %). I due grafici si muovono insieme.</p></section>';

    h += '<section class="sez-card sez-metriche"><h3>Minime e massime per famiglia</h3><ul class="famiglie">' +
      g.famiglie.map(f => '<li><span>' + esc(f.nome) + ' <span class="nota">(' + f.modelli + (f.modelli === 1 ? ' modello' : ' modelli') + ')</span></span><span>' + gradi(f.min) + ' / ' + gradi(f.max) + '</span></li>').join('') + '</ul>';

    h += pagellaHtml(v);
    h += storico(v) + '</section>';
    h += '<section class="sez-card sez-stazione"><h3 id="sez-stazione">Stazione vicina</h3><div id="stazione"><p class="nota">Cerco la stazione…</p></div></section>';

    const quante = r.modelli.filter(m => m.T).length;
    h += '<p class="nota fonti-scheda">Modelli in uso: <b>' + quante + '</b> in ' + r.famiglieInUso + ' famiglie (media prima dentro ogni famiglia, poi tra le famiglie)' +
      (r.ensemble ? ' · ensemble ECMWF ' + r.ensemble + ' scenari' : '') + '. Quota usata: ' + (ok(quota) ? quota + ' m' : 'scelta dal servizio') + '. ' +
      'Dati Open-Meteo' + (v.mare ? ' (anche mare)' : '') + ' (anche previsioni passate), stazioni IEM, Provincia di Bolzano, Meteotrentino (CC-BY 4.0), Fonte: Arpa Piemonte - www.arpa.piemonte.it (CC BY 4.0, dati rielaborati), Centro Funzionale Valle d\'Aosta (CC BY 4.0), valanghe EAWS. ' +
      'Aggiornato alle ' + new Date(v.ora).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) + '.' +
      (v.errori && v.errori.length ? ' Non arrivati: ' + esc(v.errori.join('; ')) + '.' : '') + '</p>';
    h += '</div>';
    $('pannello').innerHTML = h;
    collegaTesta(l, ctx);
    collegaLinguette();
    $('pannello').querySelectorAll('.tab-giorni [data-rel]').forEach(b => b.addEventListener('click', () => ctx.scegliGiorno(+b.dataset.rel)));
    // ora per ora: aperta o chiusa si ricorda anche le volte dopo; le ore già passate di oggi si mostrano a richiesta
    const det = $('ora-per-ora');
    if (det) det.addEventListener('toggle', () => { oreAperte = det.open; try { localStorage.setItem('mr_ore', det.open ? '1' : '0'); } catch (e) { /* niente */ } });
    const bp = $('ore-passate');
    if (bp) bp.addEventListener('click', () => {
      orePassate = !orePassate;
      $('tabella-ore').classList.toggle('con-passate', orePassate);
      bp.textContent = testoOrePassate(+bp.dataset.ore);
      bp.setAttribute('aria-expanded', String(orePassate));
    });
    $('zoom-grafici').addEventListener('click', () => {
      tuttiIGiorni = !tuttiIGiorni;
      const p = $('pannello'), su = p.scrollTop;
      disegna(l, ctx, v); aggiungiExtra(l, v);
      p.scrollTop = su;
    });
    // la fila dei giorni parte dal giorno scelto (sul telefono non si vede tutta)
    const scelto = $('pannello').querySelector('.tab-giorni [aria-pressed="true"]');
    if (scelto) {
      const fila = scelto.parentNode, r = scelto.getBoundingClientRect(), c = fila.getBoundingClientRect();
      if (r.left < c.left || r.right > c.right) fila.scrollLeft += r.left - c.left - 70;
    }
    grafici(v, g);
  }

  // La correzione vale davvero solo se ha imparato da una stazione vera: senza stazione impara dai dati
  // del servizio stesso (cioè da un altro modello), quindi si mostra in grigio e non si usa nei numeri verdi.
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
  // Quanto ha sbagliato davvero, nei giorni scorsi, quello che la scheda mostra (minima e massima),
  // con l'anticipo giusto: oggi e domani previsioni fatte il giorno prima, dopo quelle fatte 2 giorni prima.
  function testoErrori(p, g) {
    const vt = (g.rel >= 2 && p.voto2 && p.voto2.min) ? p.voto2 : p.voto;
    if (!vt) return '';
    if (!vt.min || !vt.max) {
      return vt.ora ? 'Errore medio ora per ora nei giorni di prova: ' + num(p.usa ? vt.ora.corretta : vt.ora.semplice, 1) + '° (media dei modelli ' + num(vt.ora.semplice, 1) + '°).' : '';
    }
    const q = (x, usa) => num(usa ? x.corretta : x.semplice, 1) + '°' + (usa ? '' : ' (qui resta la media dei modelli)');
    return 'Prova sugli ultimi ' + vt.min.n + ' giorni, con previsioni fatte ' + (vt === p.voto2 ? '2 giorni' : 'il giorno') + ' prima: minima sbagliata in media di ' +
      q(vt.min, p.usaMin) + ', massima di ' + q(vt.max, p.usaMax) + ' (media dei modelli: ' + num(vt.min.semplice, 1) + '° e ' + num(vt.max.semplice, 1) + '°).' +
      (g.rel >= 3 ? ' Per i giorni più lontani l\'errore è più grande.' : '');
  }
  function fasciaCorretta(v, g, f) {
    const d = conStazione(v) && v.corretta.giorni[g.data];
    if (!d || !d.fasce) return '';
    const val = d.fasce[MR.previsione.FASCE.findIndex(x => x.nome === f.nome)];
    return ok(val) ? '<span class="corr" title="valore corretto">' + gradi(val) + '</span>' : '';
  }
  function riquadroCorretto(v, g) {
    const c = v.corretta, p = c && c.pagella;
    const spento = testo => '<div class="valore spento"><span class="etichetta">Valore corretto</span><span class="grande">–</span><span class="nota">' + testo + '</span></div>';
    if (!p) return spento('non disponibile ora (pagella dei modelli non arrivata)');
    if (!p.usa && !p.usaMin && !p.usaMax) return spento('qui si usa la media: ' + esc(p.motivo));
    if (g.rel < 0) return spento('per i giorni passati vale la stazione (sotto)');
    const d = c.giorni[g.data];
    if (!d) return spento('non disponibile per questo giorno');
    // dove minima o massima non si correggono (non battono la media) vale la media
    const tmax = d.tmax ?? g.tmax, tmin = d.tmin ?? g.tmin;
    if (!estremiVeri(v)) {
      return '<div class="valore spento"><span class="etichetta">Stima corretta · poco affidabile</span>' +
        '<span><span class="grande">' + gradi(tmax) + '</span><span class="nota"> min ' + gradi(tmin) + '</span></span>' +
        '<span class="nota">Nessuna stazione vicina: ' + gradi(tmax) + ' / ' + gradi(tmin) + ', imparato dai giorni passati del servizio e non da misure vere. Meglio guardare la media.</span></div>';
    }
    return '<div class="valore corretto"><span class="etichetta">Valore corretto</span>' +
      '<span><span class="grande">' + gradi(tmax) + '</span><span class="nota"> min ' + gradi(tmin) + '</span></span>' +
      '<span class="nota">' + (p.riferimento.tipo === 'stazione' ? 'Imparato dalla stazione ' + esc(stazioneEstremi(p))
        : 'Minima e massima imparate dalle misure della stazione ' + esc(stazioneEstremi(p))) + '. ' + testoErrori(p, g) + '</span></div>';
  }

  // ------------------------------------------------ tessere del giorno (stile «Cruscotto»)
  // pioggia, vento e nuvole del giorno scelto, ognuna con il suo andamento ora per ora (media dei modelli)
  // fondo: il valore minimo che riempie il riquadro (così pochi decimi di mm restano bassi)
  function mini(vals, varColore, barre, fondo) {
    const n = vals.length, max = Math.max(fondo, ...vals.filter(ok));
    if (!n) return '';
    if (barre) {
      return '<svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">' + vals.map((x, i) => {
        const a = ok(x) ? Math.max(0, x) / max * 22 : 0;
        return a > 0 ? '<rect x="' + (i * 100 / n + 0.6).toFixed(2) + '" y="' + (24 - a).toFixed(2) + '" width="' + (100 / n - 1.2).toFixed(2) + '" height="' + a.toFixed(2) + '" rx=".8" style="fill:var(' + varColore + ')"/>' : '';
      }).join('') + '<line x1="0" y1="23.5" x2="100" y2="23.5" style="stroke:var(--linea)" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>';
    }
    const p = vals.map((x, i) => (i * 100 / Math.max(1, n - 1)).toFixed(2) + ',' + (23 - (ok(x) ? x : 0) / max * 19).toFixed(2)).join(' ');
    return '<svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,24 ' + p + ' 100,24" style="fill:var(' + varColore + ');opacity:.16"/>' +
      '<polyline points="' + p + '" fill="none" style="stroke:var(' + varColore + ')" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>';
  }
  function tessere(v, g) {
    const r = v.r, ore = r.ore;
    const idx = r.tempi.map((t, i) => t.startsWith(g.data) ? i : -1).filter(i => i >= 0);
    if (!ore || idx.length < 12) return '';
    const col = k => idx.map(i => ore[i][k]);
    const giorno = idx.filter(i => { const h = +r.tempi[i].slice(11, 13); return h >= 8 && h <= 20; }).map(i => ore[i].C).filter(ok);
    const nuvole = giorno.length ? giorno.reduce((a, b) => a + b, 0) / giorno.length : null;
    const iMax = idx.reduce((a, i) => (ore[i].V ?? -1) > (ore[a].V ?? -1) ? i : a, idx[0]);
    const tess = (icona, fondo, titolo, valore, grafico) => '<div class="tessera"><div class="t1"><i style="background:var(' + fondo + ')" aria-hidden="true">' + icona + '</i>' +
      titolo + '</div><div class="v">' + valore + '</div>' + grafico + '</div>';
    return '<div class="tessere">' +
      tess('●', '--pioggia', g.rel < 0 ? 'Pioggia caduta' : 'Pioggia', num(g.mm, 1) + '<small> mm' + (g.rel < 0 ? ' · ricostruita' : ok(g.prob1mm) ? ' · ' + pct(g.prob1mm) : '') + '</small>', mini(col('P'), '--pioggia', true, 2)) +
      tess('≋', '--vento', 'Vento', (ok(g.vMax) ? Math.round(g.vMax) : '–') + '<small> km/h ' + dirTesto(ore[iMax].DIR) + '</small>', mini(col('V'), '--vento', false, 20)) +
      tess('☁', '--nuvole', 'Nuvole', pct(nuvole) + '<small> 8–20</small>', mini(col('C'), '--nuvole', false, 100)) +
      '</div>';
  }

  // riepilogo rapido in cima: voto, temperatura e pioggia del giorno scelto (gli stessi valori della mappa)
  function riepilogo(g) {
    const voto = g.giornata.voto;
    const carta = (classe, titolo, valore, sotto) => '<div class="' + classe + '"><span class="et">' + titolo + '</span><span class="val">' + valore + '</span>' +
      '<span class="sotto">' + sotto + '</span></div>';
    return '<div class="riepilogo">' +
      carta('voto', 'Voto bel tempo', (ok(voto) ? voto : '–') + '<small>/10</small>', '8–20') +
      carta('temp', 'Temperatura', (ok(g.tmax) ? Math.round(g.tmax) : '–') + '<small>°C</small>', 'min ' + (ok(g.tmin) ? Math.round(g.tmin) + ' °C' : '–') + ' · media modelli') +
      carta('acqua', g.rel < 0 ? 'Pioggia caduta' : 'Pioggia', num(g.mm, 1) + '<small>mm</small>',
        g.rel < 0 ? 'ricostruita' : ok(g.prob1mm) ? pct(g.prob1mm) + ' prob. ≥ 1 mm' : 'nel giorno') +
      '</div>';
  }

  // ------------------------------------------------ in cima alla scheda (solo per oggi): come nel mockup Editoriale
  function adesso(l, v, g) {
    const r = v.r, ore = r.ore;
    if (g.rel !== 0 || !ore || !r.tempi) return '';
    const oraStr = new Date(Date.now() + orarioPosto(v)).toISOString().slice(0, 13);
    const i0 = r.tempi.findIndex(t => t.slice(0, 13) === oraStr);
    if (i0 < 0 || !ore[i0] || !ok(ore[i0].T)) return '';
    const o = ore[i0], h0 = +r.tempi[i0].slice(11, 13);
    const prob = ok(o.eP) ? o.eP : o.PP;
    const buio = eBuio(v, g);
    const carta = '<section class="sez-card adesso-carta"><div class="adesso-prima"><span class="etichetta">' + esc(l.n) + ' · adesso</span>' +
      '<div class="adesso-t"><span class="adesso-gradi">' + Math.round(o.T) + '°C</span>' + MR.simboli.svg(MR.previsione.simboloOra(o, prob), buio(h0), 52) + '</div></div>' +
      '<div class="adesso-dato"><span class="etichetta">Percepita</span><b>' + (ok(o.TA) ? Math.round(o.TA) + '°C' : '–') + '</b></div>' +
      '<div class="adesso-dato"><span class="etichetta">Nuvole</span><b>' + pct(o.C) + '</b></div></section>';

    // prossime 12 ore: linea della temperatura media con l'area sotto
    const punti = [];
    for (let i = i0; i < Math.min(ore.length, i0 + 13); i++) if (ok(ore[i].T)) punti.push({ h: +r.tempi[i].slice(11, 13), t: ore[i].T, k: i - i0 });
    let grafico = '';
    if (punti.length > 2) {
      const W = 600, H = 190, x0 = 40, x1 = 588, y0 = 18, y1 = 160;
      const tt = punti.map(p => p.t);
      let lo = Math.floor(Math.min(...tt)) - 1, hi = Math.ceil(Math.max(...tt)) + 1;
      const X = k => x0 + (x1 - x0) * k / 12, Y = t => y1 - (y1 - y0) * (t - lo) / (hi - lo);
      const linea = punti.map((p, n) => (n ? 'L' : 'M') + X(p.k).toFixed(1) + ' ' + Y(p.t).toFixed(1)).join(' ');
      const area = linea + ' L' + X(punti[punti.length - 1].k).toFixed(1) + ' ' + y1 + ' L' + X(punti[0].k).toFixed(1) + ' ' + y1 + ' Z';
      const passo = Math.max(1, Math.round((hi - lo) / 3));
      let righe = '';
      for (let t = lo; t <= hi; t += passo) righe += '<line x1="' + x0 + '" x2="' + x1 + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" class="ag-riga"/>' +
        '<text x="' + (x0 - 8) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end" class="ag-asse">' + t + '°</text>';
      const etich = punti.filter(p => p.k % 2 === 0).map(p => '<text x="' + X(p.k).toFixed(1) + '" y="' + (y1 + 22) + '" text-anchor="middle" class="ag-asse">' + p.h + '</text>').join('');
      const p0 = punti[0];
      const fumetto = '<g transform="translate(' + X(p0.k).toFixed(1) + ' ' + Y(p0.t).toFixed(1) + ')"><circle r="5" class="ag-punto"/>' +
        '<rect x="-6" y="-34" width="74" height="22" rx="6" class="ag-fumetto"/><text x="31" y="-19" text-anchor="middle" class="ag-fumetto-t">' + due(p0.h) + ':00 · ' + Math.round(p0.t) + '°C</text></g>';
      grafico = '<section class="sez-card andamento-carta"><div class="andamento-testa"><div><h3>Andamento orario</h3><span class="nota">Prossime 12 ore · media dei modelli</span></div>' +
        '<span class="nota">min ' + Math.round(Math.min(...tt)) + '° · max ' + Math.round(Math.max(...tt)) + '°</span></div>' +
        '<svg class="andamento" viewBox="0 0 ' + W + ' ' + (H + 4) + '" role="img" aria-label="Temperatura delle prossime 12 ore, da ' + Math.round(Math.min(...tt)) + ' a ' + Math.round(Math.max(...tt)) + ' gradi">' +
        '<defs><linearGradient id="ag-sfuma" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(37,99,235,.22)"/><stop offset="1" stop-color="rgba(37,99,235,0)"/></linearGradient></defs>' +
        righe + '<path d="' + area + '" fill="url(#ag-sfuma)"/><path d="' + linea + '" class="ag-linea"/>' + etich + fumetto + '</svg></section>';
    }

    const voto = g.giornata.voto;
    const coppia = '<div class="adesso-coppia"><section class="sez-card"><span class="etichetta">Vento</span><span class="adesso-grande">' + (ok(o.V) ? Math.round(o.V) + ' km/h' : '–') + '</span>' +
      '<span class="nota">' + (ok(o.DIR) ? 'da ' + dirTesto(o.DIR) : '') + (ok(o.R) ? ' · raffiche ' + Math.round(o.R) + ' km/h' : '') + '</span></section>' +
      '<section class="sez-card"><span class="etichetta">Voto bel tempo</span><span class="adesso-grande"><span class="voto-n">' + (ok(voto) ? voto : '–') + '</span><small>/10</small></span>' +
      '<span class="nota">oggi, dalle 8 alle 20</span></section></div>';
    return carta + grafico + coppia;
  }

  function avvisi(l, v, g) {
    let h = '';
    if (l.e) h += '<p class="avviso-quota">Posto esposto: temperatura e vento sono calcolati nell\'aria libera alla quota del posto.</p>';
    if (eMontagna(l, v.quota)) h += '<p class="avviso-quota">In montagna il tempo cambia in fretta: prima di partire guarda anche i bollettini locali e il bollettino valanghe.</p>';
    if (v.posto && v.posto.tipo === 'fondovalle o conca') {
      // fasce[0] è la notte (0–6) del giorno scelto: si dice di quale giorno si parla
      const notte = g.fasce[0];
      const calma = g.rel >= 0 && notte && (notte.nuvole ?? 100) < 30 && (notte.vMax ?? 99) < 10;
      const quale = g.rel === 0 ? 'la notte di oggi (0–6) è prevista' : g.rel === 1 ? 'la notte di domani (0–6) è prevista' : 'la notte di ' + etichetta(g) + ' (0–6) è prevista';
      h += '<p class="avviso-quota' + (calma ? ' forte' : '') + '">Fondovalle o conca (' + Math.abs(v.posto.dislivello) + ' m sotto i dintorni): ' +
        (calma ? quale + ' serena e senza vento, la minima può essere 2–5° più bassa della previsione.'
          : 'con notti serene e senza vento le minime vere possono essere più basse della previsione.') + '</p>';
    }
    return h;
  }

  // ------------------------------------------------ dati per la gita
  function gita(l, v, g) {
    const righe = [];
    const riga = (nome, valore, nota, livello) => righe.push('<tr class="' + (livello || '') + '"><th>' + nome + '</th><td>' + valore + (nota ? '<div class="nota">' + nota + '</div>' : '') + '</td></tr>');
    // vento
    if (ok(g.vMax)) {
      const lv = g.vMax >= 70 ? ['molto forte', 'allarme'] : g.vMax >= 50 ? ['forte', 'attenzione'] : g.vMax >= 30 ? ['moderato', 'nota-gialla'] : ['debole', ''];
      const ore = v.r.ore, idx = v.r.tempi.map((t, i) => t.startsWith(g.data) ? i : -1).filter(i => i >= 0);
      const iMax = idx.reduce((a, i) => (ore[i].V ?? -1) > (ore[a].V ?? -1) ? i : a, idx[0]);
      riga('Vento' + (l.e ? ' in quota' : ''), kmh(g.vMax) + ' ' + dirTesto(ore[iMax].DIR) + ' · ' + lv[0],
        'raffiche fino a ' + kmh(g.rMax) + (g.rMax >= 70 ? ': pericolose su creste e passi' : g.rMax >= 50 ? ': fastidiose, attenzione in cresta' : ''), lv[1]);
    }
    // percepita
    if (ok(g.taMin)) {
      let nota = '', lv = '';
      if (g.taMin < -25) { nota = 'rischio di congelamento in pochi minuti: coprire viso e mani'; lv = 'allarme'; }
      else if (g.taMin < -15) { nota = 'molto freddo: coprire viso e mani'; lv = 'attenzione'; }
      else if (g.taMax > 32) { nota = 'caldo afoso: evitare le ore centrali'; lv = 'attenzione'; }
      riga('Temperatura percepita', gradi(g.taMin) + ' / ' + gradi(g.taMax), nota + (l.e ? (nota ? ' · ' : '') + 'calcolata col vento in quota' : ''), lv);
    }
    // temporali
    if (g.rel >= 0 && ok(g.probTemporale)) {
      const lv = g.probTemporale >= 40 ? ['probabili', 'attenzione'] : g.probTemporale >= 20 ? ['possibili', 'nota-gialla'] : ['poco probabili', ''];
      riga('Temporali', lv[0] + ' (' + pct(g.probTemporale) + ' dei modelli)',
        (ok(g.capeMax) && g.capeMax > 1000 ? 'molta energia in aria (CAPE ' + Math.round(g.capeMax) + '): possibili temporali forti' : '') +
        (ok(g.fulMax) && g.fulMax > 0 ? (g.capeMax > 1000 ? ' · ' : '') + 'possibili fulmini secondo ICON' : ''), lv[1]);
    }
    // neve e zero termico
    if (ok(g.ztMin)) riga('Zero termico', metri(g.ztMin) + (g.ztMax - g.ztMin > 100 ? ' – ' + metri(g.ztMax) : ''),
      ok(v.quota) && g.ztMin < v.quota ? 'sotto la quota del posto: si gela' : '');
    if (g.neveCm > 0.5 || ok(g.qnMin)) riga('Neve', (g.neveCm > 0.5 ? num(g.neveCm, 0) + ' cm di neve fresca' : 'niente neve fresca'),
      (ok(g.qnMin) && g.mm > 0.5 ? 'quota neve da ' + metri(g.qnMin) : '') + (ok(g.manto) && g.manto > 0.02 ? (ok(g.qnMin) && g.mm > 0.5 ? ' · ' : '') + 'neve al suolo circa ' + Math.round(g.manto * 100) + ' cm' : ''));
    if (g.rigelo) riga('Rigelo', 'sì', 'sopra zero di giorno e sotto zero di notte: ghiaccio su strade e sentieri', 'nota-gialla');
    else if (g.gelo) riga('Gelo', 'tutto il giorno sotto zero', '');
    // visibilità, sole, UV
    if (ok(g.visMin)) riga('Visibilità minima (8–20)', g.visMin >= 10000 ? 'buona' : num(g.visMin / 1000, 1) + ' km', g.visMin < 1000 ? 'nebbia' : '', g.visMin < 1000 ? 'nota-gialla' : '');
    if (ok(g.sole)) riga('Ore di sole', num(g.sole, 1) + ' h', alba(v, g));
    if (ok(g.uvMax) && g.uvMax >= 3) riga('Indice UV', num(g.uvMax, 0), g.uvMax >= 6 ? 'alto: crema e occhiali' : 'moderato', g.uvMax >= 6 ? 'nota-gialla' : '');
    // mare
    if (v.mare) {
      const idx = v.mare.time.map((t, i) => t.startsWith(g.data) ? i : -1).filter(i => i >= 0);
      const onde = idx.map(i => v.mare.wave_height[i]).filter(ok), acqua = idx.map(i => v.mare.sea_surface_temperature[i]).filter(ok);
      if (onde.length) riga('Mare', 'onde fino a ' + num(Math.max(...onde), 1) + ' m', acqua.length ? 'acqua ' + gradi(acqua.reduce((a, b) => a + b, 0) / acqua.length) : '',
        Math.max(...onde) >= 2 ? 'attenzione' : '');
    }
    // valanghe (si riempie dopo)
    const zona = MR.zoneValanghe && MR.zoneValanghe.IT && MR.zoneValanghe.IT[l.n + '|' + l.r];
    if (zona && eMontagna(l, v.quota) && (g.rel === 0 || g.rel === 1)) righe.push('<tr id="riga-valanghe"><th>Pericolo valanghe</th><td class="nota">cerco il bollettino…</td></tr>');
    else if (!zona && l.paese && l.paese !== 'IT' && eMontagna(l, v.quota)) {
      // all'estero per ora solo il collegamento ai bollettini ufficiali
      righe.push('<tr><th>Pericolo valanghe</th><td class="nota"><a href="https://www.avalanches.org" target="_blank" rel="noopener">Bollettini valanghe europei (EAWS)</a></td></tr>');
    }
    return '<h3>Dati per la gita</h3><table class="dati gita"><tbody>' + righe.join('') + '</tbody></table>';
  }
  function alba(v, g) {
    if (!v.storico || !v.storico.sunrise) return '';
    const i = v.storico.time.indexOf(g.data);
    if (i < 0) return '';
    return 'alba ' + v.storico.sunrise[i].slice(11) + ' · tramonto ' + v.storico.sunset[i].slice(11);
  }

  // ------------------------------------------------ ora per ora
  // Le 24 ore del giorno scelto, con la media dei modelli (come i grafici). Di oggi si vedono dall'ora
  // attuale in poi; le ore già passate si aprono col pulsante.
  let oreAperte = (() => { try { return localStorage.getItem('mr_ore') !== '0'; } catch (e) { return true; } })();
  let orePassate = false;
  const due = n => String(n).padStart(2, '0');
  const testoOrePassate = n => orePassate ? 'Nascondi le ore già passate' : 'Mostra anche le ore già passate (00–' + due(n - 1) + ')';
  // buio prima dell'alba e dopo il tramonto del posto (se non si sa: dalle 18 alle 7)
  function eBuio(v, g) {
    let su = 7, giu = 18;
    const s = v.storico, i = s && s.sunrise ? s.time.indexOf(g.data) : -1;
    if (i >= 0 && s.sunrise[i] && s.sunset[i]) {
      const ore = t => +t.slice(11, 13) + +t.slice(14, 16) / 60;
      su = ore(s.sunrise[i]); giu = ore(s.sunset[i]);
    }
    return h => h + 0.5 < su || h + 0.5 > giu;
  }
  function oraPerOra(l, v, g) {
    const r = v.r, ore = r.ore;
    const idx = r.tempi.map((t, i) => t.startsWith(g.data) ? i : -1).filter(i => i >= 0);
    if (!idx.length || !ore) return '';
    const buio = eBuio(v, g);
    const adesso = g.rel === 0 ? new Date(Date.now() + orarioPosto(v)).getUTCHours() : -1;
    const corr = conStazione(v) && g.rel >= 0 ? v.corretta.T : null;
    const conProb = g.rel >= 0;
    const conNeve = idx.some(i => ore[i].NEVE >= 0.1);
    const conZero = eMontagna(l, v.quota) && idx.some(i => ok(ore[i].ZT));
    const zero = '<span class="nota">0</span>';
    const testa = '<tr><th>Ora</th><th></th><th>Temp.</th>' + (corr ? '<th class="corr">Corretta</th>' : '') + '<th>Percepita</th>' +
      '<th>Pioggia<br>mm</th>' + (conProb ? '<th>Prob.<br>pioggia</th>' : '') + '<th>Vento<br>km/h</th><th>Raffiche</th>' +
      '<th>Nuvole</th><th>Umidità</th>' + (conNeve ? '<th>Neve<br>cm</th>' : '') + (conZero ? '<th>Zero<br>termico</th>' : '') + '</tr>';
    const righe = idx.map(i => {
      const o = ore[i], h = +r.tempi[i].slice(11, 13);
      const prob = conProb ? (ok(o.eP) ? o.eP : o.PP) : null;
      const classi = (h < adesso ? 'passata' : '') + (h === adesso ? ' adesso' : '');
      return '<tr' + (classi.trim() ? ' class="' + classi.trim() + '"' : '') + '>' +
        '<th>' + due(h) + (h === adesso ? '<span class="nota"> ora</span>' : '') + '</th>' +
        '<td class="sim">' + MR.simboli.svg(MR.previsione.simboloOra(o, prob), buio(h), 22) + '</td>' +
        '<td' + (ok(o.T) ? ' class="tc" style="--tc:' + MR.temperatura.colore(o.T) + '"' : '') + '><b>' + gradi(o.T) + '</b></td>' +
        (corr ? '<td class="corr">' + gradi(corr[i]) + '</td>' : '') +
        '<td>' + gradi(o.TA) + '</td>' +
        '<td>' + (ok(o.P) && o.P >= 0.05 ? num(o.P, 1) : zero) + '</td>' +
        (conProb ? '<td' + (ok(prob) && prob > 0 ? ' class="pc" style="--pp:' + Math.round(Math.min(100, prob) * 0.45) + '"' : '') + '>' + pct(prob) + '</td>' : '') +
        '<td>' + (ok(o.V) ? Math.round(o.V) + ' <span class="nota">' + dirTesto(o.DIR) + '</span>' : '–') + '</td>' +
        '<td>' + (ok(o.R) ? Math.round(o.R) : '–') + '</td>' +
        '<td>' + pct(o.C) + '</td><td>' + pct(o.UR) + '</td>' +
        (conNeve ? '<td>' + (o.NEVE >= 0.1 ? num(o.NEVE, 1) : zero) + '</td>' : '') +
        (conZero ? '<td>' + metri(o.ZT) + '</td>' : '') + '</tr>';
    }).join('');
    const passate = adesso > 0 ? adesso : 0;
    return '<details class="ora-per-ora" id="ora-per-ora"' + (oreAperte ? ' open' : '') + '><summary>Ora per ora · ' + esc(etichetta(g).toLowerCase()) + '</summary>' +
      (passate ? '<button type="button" class="link" id="ore-passate" data-ore="' + passate + '" aria-expanded="' + orePassate + '">' + testoOrePassate(passate) + '</button>' : '') +
      '<div class="tabella-scorre"><table class="dati ore' + (orePassate ? ' con-passate' : '') + '" id="tabella-ore"><thead>' + testa + '</thead><tbody>' + righe + '</tbody></table></div>' +
      '<p class="nota">Media dei modelli, ora per ora' + (g.rel < 0 ? ' (giorno passato: valori ricostruiti)' : '') + '.' +
      (conProb ? ' Prob. pioggia: quanto è probabile che piova in quell\'ora' + (r.ensemble ? ' (51 scenari ECMWF)' : '') + '.' : '') +
      (corr ? ' In verde: la temperatura corretta con la stazione. Minima e massima in alto sono corrette a parte (sono più precise), quindi possono differire di poco da questi valori.' : '') +
      (l.e ? ' Posto esposto: temperatura e vento nell\'aria libera alla quota del posto.' : '') +
      (g.rel > ULTIMO_DETTAGLIATO ? ' Oltre dopodomani l\'ora esatta è poco sicura: guarda più l\'andamento.' : '') + '</p></details>';
  }

  // ------------------------------------------------ pagella dei modelli (fase 4)
  const NOMI_MODELLI = { icon_global: 'ICON mondiale', icon_eu: 'ICON europeo', icon_d2: 'ICON-D2', italia_meteo_arpae_icon_2i: 'ICON-2I (Italia)',
    meteoswiss_icon_ch1: 'ICON svizzero 1 km', meteoswiss_icon_ch2: 'ICON svizzero 2 km', ecmwf_ifs: 'ECMWF 9 km', ecmwf_ifs025: 'ECMWF 25 km',
    ecmwf_aifs025_single: 'ECMWF AIFS', meteofrance_arpege_europe: 'ARPEGE', meteofrance_arome_france: 'AROME', meteofrance_arome_france_hd: 'AROME HD',
    knmi_harmonie_arome_europe: 'HARMONIE olandese', dmi_harmonie_arome_europe: 'HARMONIE danese', gfs_global: 'GFS', ukmo_global_deterministic_10km: 'UKMO', ukmo_uk_deterministic_2km: 'UKMO inglese 2 km',
    gem_global: 'GEM', jma_gsm: 'JMA', cma_grapes_global: 'CMA' };
  function pagellaHtml(v) {
    const p = v.corretta && v.corretta.pagella;
    if (!p) return '';
    const r = p.riferimento;
    let h = '<h3>Pagella dei modelli qui</h3><p class="nota">' +
      (r.tipo === 'stazione' ? 'Giudice: la stazione ' + esc(r.nome) + ' (' + esc(MR.osservazioni.descrivi(r)) + ', a ' + num(r.km, 0) + ' km, ' + r.quota + ' m).'
        : 'Giudice ora per ora: i giorni passati del servizio, perché ' + esc(r.motivo) + '. Correzione meno affidabile.') +
      (r.estremi && (r.tipo !== 'stazione' || r.estremi.codice !== r.codice) ? ' Giudice di minima e massima: la stazione ' + esc(r.estremi.nome) + ' (' +
        esc(MR.osservazioni.descrivi(r.estremi)) + ', a ' + num(r.estremi.km, 0) + ' km, ' + r.estremi.quota + ' m), con le minime e massime vere pubblicate.' : '') +
      ' Previsioni fatte 1 e 2 giorni prima, ultimi ' + p.giorni + ' giorni.' +
      (r.tipo === 'stazione' || r.estremi ? ' L\'errore dei modelli si misura nel punto della stazione, alla sua quota, e si toglie alle previsioni di questo posto.' : '') + '</p>';
    if (p.voto && p.voto.ora) {
      const riga = (nome, x, usa) => x ? '<tr><th>' + nome + '</th><td>' + num(x.semplice, 2) + '°</td><td>' + (usa ? '<b>' + num(x.corretta, 2) + '°</b>' : num(x.corretta, 2) + '° <span class="nota">(non usata)</span>') + '</td></tr>' : '';
      const blocco = (titolo, vt) => vt ? '<tr><th colspan="3" class="sotto-titolo">' + titolo + '</th></tr>' + riga('ora per ora', vt.ora, p.usa) + riga('minima', vt.min, p.usaMin) + riga('massima', vt.max, p.usaMax) : '';
      h += '<div class="tabella-scorre"><table class="dati voti"><thead><tr><th>errore medio</th><th>media dei modelli</th><th>corretta</th></tr></thead><tbody>' +
        blocco('Previsioni fatte il giorno prima', p.voto) + blocco('Previsioni fatte 2 giorni prima', p.voto2) + '</tbody></table></div>' +
        '<p class="nota">Voto onesto: ogni giorno è giudicato imparando solo dai giorni che lo precedono, come succede davvero' +
        (p.voto.min ? ' (' + p.voto.min.n + ' giorni giudicati)' : '') + '. Ora per ora, minima e massima si correggono ognuna solo se qui battono la media dei modelli.' +
        (p.usa || p.usaMin || p.usaMax ? '' : ' Qui non migliora, quindi si mostra la media dei modelli.') + '</p>';
    }
    const lista = Object.entries(p.pag1).sort((a, b) => a[1].e - b[1].e);
    if (lista.length) {
      const segno = x => ok(x) ? (x > 0 ? '+' : '') + num(x, 1) + '°' : '–';
      const est = p.est1 || {};
      // la tabella è larga: scorre da sola, senza far scorrere di lato tutta la scheda
      h += '<div class="tabella-scorre"><table class="dati storico pagella"><thead><tr><th>modello</th><th>errore ora per ora dopo la correzione</th><th>sbaglia di solito la minima / la massima</th><th>peso</th></tr></thead><tbody>' +
        lista.map(([id, m]) => '<tr><th>' + esc(NOMI_MODELLI[id] || id) + '</th><td>' + num(m.e, 1) + '°</td><td>' + (est[id] ? segno(est[id].bn) + ' / ' + segno(est[id].bx) : '–') +
          '</td><td>' + Math.round(m.w * 100) + '%</td></tr>').join('') + '</tbody></table></div>' +
        '<p class="nota">"+1°" vuol dire che il modello qui di solito prevede 1° in più del vero. Il peso è più alto per chi qui sbaglia meno. Sono esclusi i modelli con meno di 10 giorni di dati.</p>';
    }
    return h;
  }

  // ------------------------------------------------ storico
  function storico(v) {
    const s = v.storico;
    if (!s) return '';
    const oggi = v.r.giorni.find(g => g.rel === 0);
    const fine = oggi ? s.time.indexOf(oggi.data) : -1;
    if (fine < 1) return '';
    const riga = n => {
      const i0 = Math.max(0, fine - n), idx = [];
      for (let i = i0; i < fine; i++) idx.push(i);
      const col = k => idx.map(i => s[k][i]).filter(ok);
      const somma = a => a.reduce((x, y) => x + y, 0);
      const med = a => a.length ? somma(a) / a.length : null;
      return '<tr><th>Ultimi ' + n + ' giorni</th><td>' + col('precipitation_sum').filter(x => x >= 1).length + '</td><td>' + num(somma(col('precipitation_sum')), 0) +
        '</td><td>' + num(somma(col('sunshine_duration')) / 3600, 0) + '</td><td>' + gradi(med(col('temperature_2m_min'))) + ' / ' + gradi(med(col('temperature_2m_max'))) +
        '</td><td>' + num(Math.max(...col('wind_gusts_10m_max'), -1), 0) + '</td></tr>';
    };
    return '<h3 id="sez-andata">Com\'è andata</h3><div class="tabella-scorre"><table class="dati storico"><thead><tr><th></th><th>giorni di pioggia</th><th>mm</th><th>ore di sole</th><th>media min / max</th><th>raffica max km/h</th></tr></thead><tbody>' +
      [3, 7, 14, 30].map(riga).join('') + '</tbody></table></div>' +
      '<h3>Ultimi 30 giorni · <span class="unita">°C e mm</span></h3>' + barraLettura('s') +
      '<div id="grafico-s" class="grafico"></div><p class="nota">Linea arancione: massima · linea blu: minima (scala a sinistra in °C) · barre azzurre: pioggia (scala a destra in mm). Ultimi 30 giorni: ricostruzione del servizio previsioni (non sono misure). Giorni di pioggia: almeno 1 mm.</p>';
  }

  // ------------------------------------------------ parti che arrivano dopo (stazione, valanghe)
  async function aggiungiExtra(l, v) {
    const giorniPassati = v.r.giorni.filter(g => g.rel < 0 && g.rel >= -4);
    try {
      const m = await MR.osservazioni.misure(l, v.quota, giorniPassati.map(g => g.data));
      if (!aperta || aperta.luogo !== l || !$('stazione')) return;
      if (!m) { $('stazione').innerHTML = '<p class="nota">Nessuna stazione entro 25 km e 300 m di dislivello (reti usate: ' + esc(MR.osservazioni.retiAccese()) + ').</p>'; }
      else {
        const s = m.stazione, O = MR.osservazioni;
        // la correzione usa una stazione solo nel posto o appena accanto (js/stazioni.js, prova del 6/12/2026)
        const nota = O.correggeCon(s, v.quota) ? 'Serve a vedere quanto sbagliano i modelli qui: il valore corretto impara proprio da queste differenze.'
          : (O.FONTI[s.f] || {}).correzione === false ? 'Solo da guardare: questa rete per ora non corregge la previsione.'
          : 'Solo da guardare: la correzione usa una stazione solo se è entro ' + O.limiteKm(s) + ' km e ' + O.CORREZIONE_DISLIVELLO_MAX +
            ' m di dislivello dal posto. Nelle prove, più lontano una stazione non migliora la previsione: si impara dai giorni passati.';
        $('stazione').innerHTML = '<p class="nota">' + esc(s.n) + ' (' + esc(MR.osservazioni.descrivi(s)) + ') · a ' + num(s.km, 0) + ' km · ' + s.q + ' m</p>' +
          '<div class="tabella-scorre"><table class="dati storico"><thead><tr><th></th><th>misurata min / max</th><th>ricostruita min / max</th><th>mm misurati / ricostruiti</th></tr></thead><tbody>' +
          giorniPassati.map(g => { const o = m.giorni[g.data] || {}; return '<tr><th>' + esc(etichetta(g)) + '</th><td>' + gradi(o.tmin) + ' / ' + gradi(o.tmax) +
            '</td><td>' + gradi(g.tmin) + ' / ' + gradi(g.tmax) + '</td><td>' + (ok(o.mm) ? num(o.mm, 1) : '–') + ' / ' + num(g.mm, 1) + '</td></tr>'; }).join('') +
          '</tbody></table></div><p class="nota">' + nota + '</p>';
      }
    } catch (e) {
      if (aperta && aperta.luogo === l && $('stazione')) $('stazione').innerHTML = '<p class="nota">Stazione non raggiungibile ora (' + esc(e.message) + ').</p>';
    }
    const riga = $('riga-valanghe');
    if (riga && aperta && aperta.luogo === l) {
      const g = v.r.giorni.find(x => x.rel === aperta.ctx.rel);
      const zona = MR.zoneValanghe.IT[l.n + '|' + l.r];
      try {
        const b = await valanghe(g.data);
        const grado = b[zona];
        const cella = riga.querySelector('td');
        if (!grado) { cella.textContent = 'nessun bollettino per questa zona oggi'; return; }
        cella.className = '';
        cella.innerHTML = grado + ' – ' + NOMI_VALANGHE[grado] + '<div class="nota">grado più alto della zona ' + esc(zona) + ' (EAWS). ' +
          (grado >= 3 ? 'Pericolo marcato o più: fuori pista e scialpinismo solo con esperienza. ' : '') +
          '<a href="https://avalanches.org" target="_blank" rel="noopener">Bollettino completo</a></div>';
        riga.className = grado >= 3 ? 'allarme' : grado === 2 ? 'nota-gialla' : '';
        // lo stesso grado anche in cima alla scheda, dove si vede subito
        const alto = $('valanghe-alto');
        if (alto) {
          alto.className = 'valanghe-alto g' + grado;
          alto.innerHTML = '<span class="grado" aria-hidden="true">' + grado + '</span><span><b>Pericolo valanghe ' + grado + ' – ' + NOMI_VALANGHE[grado] + '</b>' +
            '<span class="nota">' + esc(etichetta(g)) + ' · grado più alto della zona ' + esc(zona) + ' (EAWS) · <a href="https://avalanches.org" target="_blank" rel="noopener">Bollettino completo</a></span></span>';
          alto.hidden = false;
        }
      } catch (e) {
        const cella = riga.querySelector('td');
        if (cella) cella.textContent = 'bollettino non raggiungibile ora';
      }
    }
  }

  // ------------------------------------------------ grafici (uPlot)
  let grafici_ = [];
  let tuttiIGiorni = false; // grafici su tutti i 12 giorni o sul giorno scelto (si ricorda finché la pagina è aperta)
  // grafici che si leggono insieme: 'ore' (temperatura e pioggia, stesso asse del tempo) e 'giorni' (ultimi 30 giorni)
  let gruppi = {};
  function destroyGrafici() { grafici_.forEach(u => u.destroy()); grafici_ = []; gruppi = {}; }
  const sec = t => Date.parse(t + (t.length === 10 ? 'T00:00' : '') + ':00Z') / 1000;
  // colori presi dal foglio di stile, così i grafici seguono il tema
  const colore = (nome, riserva) => (getComputedStyle(document.documentElement).getPropertyValue(nome) || '').trim() || riserva;
  const FONT_ASSI = '11px Inter, system-ui, -apple-system, sans-serif';
  // se cambia la larghezza (telefono girato, finestra allargata) i grafici si adattano (e il punto fermato resta)
  let timerMisura = null;
  window.addEventListener('resize', () => {
    clearTimeout(timerMisura);
    timerMisura = setTimeout(() => {
      grafici_.forEach(u => {
        const box = u.root.parentNode;
        if (box && box.clientWidth) u.setSize({ width: Math.max(260, box.clientWidth), height: u.height });
      });
      Object.values(gruppi).forEach(mostraFermo);
    }, 200);
  });

  // ------------------------------------------------ lettura dei grafici
  // Sopra ogni grafico c'è una barra fissa con il momento e i valori esatti del punto scelto
  // (niente finestrella che copre la curva o il dito). Mouse: si segue il puntatore, un clic ferma il punto
  // (un altro clic sullo stesso punto, o «Fermo ✕», lo libera). Dito: si tocca o si trascina di lato,
  // alzando il dito il punto resta. Temperatura e pioggia si muovono insieme.
  // Solo lettura: i valori mostrati sono quelli dei grafici, nessun calcolo nuovo.
  const AIUTO = 'Muovi il mouse o il dito sul grafico per leggere ora e valori · clic o dito alzato: il punto resta fermo';
  function barraLettura(k) {
    return '<div class="lettura" id="lettura-' + k + '"><span class="lt-quando"></span><span class="lt-valori"><span class="lt-aiuto">' + AIUTO + '</span></span>' +
      '<button type="button" class="lt-sblocca" hidden aria-label="Libera il punto fermato" title="Libera il punto fermato"><span class="lt-testo">Fermo </span>✕</button></div>';
  }
  const voce = (pallino, nome, valore) => '<span class="lt-v">' + (pallino ? '<i style="background:' + pallino + '"></i>' : '') + esc(nome) + ' <b>' + valore + '</b></span>';
  const conUnita = (v, d, u) => ok(v) ? num(v, d) + ' ' + u : '–';
  const quandoOra = s => { const d = new Date(s * 1000); return SETT[d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '\n' + due(d.getUTCHours()) + ':00'; };
  const quandoGiorno = s => { const d = new Date(s * 1000); return SETT[d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1); };
  function gruppo(nome) { return gruppi[nome] || (gruppi[nome] = { grafici: [], fermo: null, sinc: false }); }
  const indice = u => { const i = u.cursor.idx; return i !== null && i !== undefined && u.cursor.left >= 0 ? i : null; };

  // mette il cursore di un grafico sull'istante x (in secondi); null = lo toglie
  function posiziona(u, x) {
    let left = -10;
    if (x !== null && x !== undefined) {
      const px = u.valToPos(x, 'x');
      if (Number.isFinite(px) && px >= 0 && px <= u.over.clientWidth) left = px;
    }
    u.setCursor({ left, top: left < 0 ? -10 : 8 });
  }
  // tutti i grafici del gruppo tornano sul punto fermato (o si svuotano se non ce n'è)
  function mostraFermo(gr) {
    gr.sinc = true;
    try { gr.grafici.forEach(u => posiziona(u, gr.fermo)); } finally { gr.sinc = false; }
  }
  function ferma(gr, x) {
    gr.fermo = x;
    gr.grafici.forEach(u => {
      const box = u.root.parentNode, m = u._mr;
      if (box) box.classList.toggle('fermo', x !== null);
      if (m && m.barra) { m.barra.classList.toggle('ferma', x !== null); m.sblocca.hidden = x === null; }
    });
    mostraFermo(gr);
  }
  function scriviLettura(u) {
    const m = u._mr;
    if (!m || !m.barra) return;
    const i = indice(u);
    m.elQuando.textContent = i === null ? '' : m.quando(u.data[0][i]);
    m.elValori.innerHTML = i === null ? '<span class="lt-aiuto">' + AIUTO + '</span>' : m.descrivi(i);
  }
  // a ogni movimento del cursore: si aggiorna la barra e gli altri grafici del gruppo vanno sullo stesso istante
  function suCursore(u) {
    scriviLettura(u);
    const gr = u._mr && u._mr.gruppo;
    if (!gr || gr.sinc) return;
    const i = indice(u), x = i === null ? null : u.data[0][i];
    gr.sinc = true;
    try { gr.grafici.forEach(a => { if (a !== u) posiziona(a, x); }); } finally { gr.sinc = false; }
  }
  // cursore: solo la linea verticale, che salta sul punto vero più vicino; pallini solo sulle serie principali
  function cursore(gr, colori) {
    return {
      y: false,
      drag: { x: false, y: false },
      move: (u, left, top) => {
        if (left < 0) return [left, top];
        const x = u.data[0][u.posToIdx(left)];
        return x === undefined ? [left, top] : [u.valToPos(x, 'x'), top];
      },
      points: {
        size: (u, si) => (colori[si] ? 11 : 0),
        width: (u, si, size) => (size ? 2.5 : 0),
        stroke: (u, si) => colori[si] || 'transparent',
        fill: () => '#FFFFFF',
      },
      // uscendo col mouse: se c'è un punto fermato si torna lì, se no la lettura si svuota
      bind: {
        mouseleave: (u, targ, handler) => e => {
          if (gr.fermo !== null) { mostraFermo(gr); return null; }
          handler(e);
          return null;
        },
      },
    };
  }
  // collega un grafico alla sua barra di lettura e al suo gruppo; il dito sul telefono
  function leggibile(u, gr, chiave, descrivi, quando) {
    const barra = $('lettura-' + chiave);
    u._mr = { gruppo: gr, barra, descrivi, quando,
      elQuando: barra && barra.querySelector('.lt-quando'), elValori: barra && barra.querySelector('.lt-valori'), sblocca: barra && barra.querySelector('.lt-sblocca') };
    gr.grafici.push(u);
    if (u._mr.sblocca) u._mr.sblocca.addEventListener('click', () => ferma(gr, null));
    const over = u.over;
    over.style.touchAction = 'pan-y'; // in su e in giù scorre la scheda, di lato si legge il grafico
    let tipo = 'mouse', dito = false;
    const segui = e => {
      const r = over.getBoundingClientRect();
      const l = Math.max(0, Math.min(r.width - 1, e.clientX - r.left));
      const x = u.data[0][u.posToIdx(l)];
      u.setCursor({ left: x === undefined ? l : u.valToPos(x, 'x'), top: Math.max(0, Math.min(r.height - 1, e.clientY - r.top)) });
    };
    let giu = null; // dove è stato premuto il pulsante del mouse (per distinguere un clic da un trascinamento)
    over.addEventListener('pointerdown', e => {
      tipo = e.pointerType;
      if (tipo === 'mouse') { giu = e.button === 0 ? [e.clientX, e.clientY] : null; return; }
      dito = true;
      segui(e);
    });
    over.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' && dito) segui(e); });
    over.addEventListener('pointerup', e => {
      if (e.pointerType === 'mouse') {
        // clic col mouse (uPlot ferma l'evento «click» sul grafico, quindi si usa il rilascio del pulsante)
        const p = giu; giu = null;
        if (!p || Math.abs(e.clientX - p[0]) > 4 || Math.abs(e.clientY - p[1]) > 4) return;
        segui(e); // il cursore va proprio dove si è cliccato
        const i = indice(u);
        if (i === null) return;
        const x = u.data[0][i];
        ferma(gr, gr.fermo === x ? null : x); // clic sullo stesso punto: lo libera
        return;
      }
      if (!dito) return;
      dito = false;
      const i = indice(u);
      if (i !== null) ferma(gr, u.data[0][i]); // alzando il dito il punto resta visibile
    });
    over.addEventListener('pointercancel', e => {
      if (e.pointerType === 'mouse') { giu = null; return; }
      dito = false; // la pagina ha preso il gesto (scorrimento in su o in giù): torna il punto fermato, se c'è
      mostraFermo(gr);
    });
    scriviLettura(u);
    return u;
  }

  // la linea della media prende il colore della temperatura (stesse fasce di 5 °C della mappa, a gradini netti)
  function lineaTemperatura(u) {
    const S = MR.temperatura.SCALA, alto = S[S.length - 1][0], basso = S[1][0];
    const y0 = u.valToPos(alto, 'y', true), y1 = u.valToPos(basso, 'y', true);
    if (!Number.isFinite(y0) || !Number.isFinite(y1) || y0 === y1) return colore('--accento-grafico', '#0284C7');
    // dall'alto (+30 °C) al basso (-15 °C): ogni confine ha il colore sopra e quello sotto nello stesso punto
    const gr = u.ctx.createLinearGradient(0, y0, 0, y1);
    const pos = t => (alto - t) / (alto - basso);
    gr.addColorStop(0, S[S.length - 1][1]);
    for (let i = S.length - 1; i >= 1; i--) {
      gr.addColorStop(pos(S[i][0]), S[i][1]);
      gr.addColorStop(pos(S[i][0]), S[i - 1][1]);
    }
    gr.addColorStop(1, S[0][1]);
    return gr;
  }
  function grafici(v, g) {
    if (!window.uPlot) return;
    const r = v.r, x = r.tempi.map(sec);
    // i tempi sono già in ora locale: li mostro così come sono
    const TZ = ts => uPlot.tzDate(new Date(ts * 1e3), 'Etc/UTC');
    const larghezza = Math.max(260, $('grafico-t').clientWidth || 300);
    const ora = new Date(Date.now() + (orarioPosto(v))).toISOString().slice(0, 16);
    const xOra = sec(ora);
    const C = { asse: colore('--testo-2', '#475569'), griglia: colore('--linea-grafico', '#E2E8F0'), famiglie: colore('--grafico-famiglie', '#CBD5E1'),
      giorno: colore('--grafico-giorno', 'rgba(250,204,21,.18)'), pioggia: colore('--pioggia', '#2563EB'), ok: colore('--ok-testo', '#15803D') };
    // giorno scelto: da mezzanotte a mezzanotte del posto; di solito si mostra quello, con 6 ore prima e dopo
    const g0 = g ? sec(g.data) : null, g1 = g0 !== null ? g0 + 86400 : null;
    const finestra = !tuttiIGiorni && g0 !== null ? { min: g0 - 6 * 3600, max: g1 + 6 * 3600 } : null;
    const lineaOra = {
      hooks: {
        drawClear: [u => {
          if (!tuttiIGiorni || g0 === null) return;
          const c = u.ctx, a = u.valToPos(g0, 'x', true), b = u.valToPos(g1, 'x', true);
          c.save(); c.fillStyle = C.giorno; c.fillRect(a, u.bbox.top, b - a, u.bbox.height); c.restore();
        }],
        draw: [u => {
          const c = u.ctx, px = u.valToPos(xOra, 'x', true);
          if (px < u.bbox.left || px > u.bbox.left + u.bbox.width) return;
          c.save(); c.strokeStyle = '#DC2626'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(px, u.bbox.top); c.lineTo(px, u.bbox.top + u.bbox.height); c.stroke(); c.restore();
        }],
      },
    };
    const asseTempo = { stroke: C.asse, font: FONT_ASSI, grid: { stroke: C.griglia }, ticks: { stroke: C.griglia },
      values: (u, vals) => vals.map(s => { const d = new Date(s * 1000); return d.getUTCHours() === 0 ? SETT[d.getUTCDay()] + ' ' + d.getUTCDate() : d.getUTCHours() + ':00'; }) };
    const zoom = u => { if (finestra) u.setScale('x', finestra); return u; };
    const ore = gruppo('ore');
    // temperatura
    const serieT = [{}], datiT = [x], coloriT = {};
    let bande;
    if (r.ensemble) {
      datiT.push(r.ore.map(o => o.eT90 ?? null), r.ore.map(o => o.eT10 ?? null));
      serieT.push({ label: '90%', stroke: 'rgba(59,130,246,.0)', points: { show: false } }, { label: '10%', stroke: 'rgba(59,130,246,.0)', points: { show: false } });
      bande = [{ series: [1, 2], fill: 'rgba(147,197,253,.35)' }];
    }
    for (const f of r.famiglieOrarie) { datiT.push(f.T); serieT.push({ label: f.nome, stroke: C.famiglie, width: 1, points: { show: false } }); }
    datiT.push(r.ore.map(o => o.T)); serieT.push({ label: 'Media', stroke: lineaTemperatura, width: 3, points: { show: false } });
    const iMedia = serieT.length - 1;
    coloriT[iMedia] = '#0F172A';
    let iCorr = -1;
    if (conStazione(v) && v.corretta.T) {
      datiT.push(v.corretta.T); serieT.push({ label: 'Corretta', stroke: C.ok, width: 2, dash: [6, 4], points: { show: false } });
      iCorr = serieT.length - 1;
      coloriT[iCorr] = C.ok;
    }
    const descriviT = i => {
      const t = datiT[iMedia][i];
      return voce(ok(t) ? MR.temperatura.colore(t) : '#0F172A', 'Media', conUnita(t, 1, '°C')) +
        (iCorr > 0 ? voce(C.ok, 'Corretta', conUnita(datiT[iCorr][i], 1, '°C')) : '') +
        (r.ensemble && ok(datiT[1][i]) && ok(datiT[2][i]) ? voce('rgba(147,197,253,1)', '80% scenari', 'da ' + num(datiT[2][i], 1) + ' a ' + num(datiT[1][i], 1) + ' °C') : '');
    };
    grafici_.push(leggibile(zoom(new uPlot({ tzDate: TZ, width: larghezza, height: 200, series: serieT, bands: bande, legend: { show: false },
      axes: [asseTempo, { stroke: C.asse, font: FONT_ASSI, grid: { stroke: C.griglia }, ticks: { stroke: C.griglia }, values: (u, vals) => vals.map(s => s + '°C'), size: 50 }],
      scales: { x: { time: true } }, cursor: cursore(ore, coloriT), hooks: { setCursor: [suCursore] }, plugins: [lineaOra] }, datiT, $('grafico-t'))),
      ore, 't', descriviT, quandoOra));
    // pioggia
    const barre = uPlot.paths && uPlot.paths.bars ? uPlot.paths.bars({ size: [0.9, 6] }) : null;
    const datiP = [x, r.ore.map(o => o.P), r.ore.map(o => o.eP ?? null)];
    const descriviP = i => voce(C.pioggia, 'Pioggia', conUnita(datiP[1][i], 1, 'mm')) +
      voce('#F59E0B', 'Probabilità', ok(datiP[2][i]) ? Math.round(datiP[2][i]) + ' %' : '–');
    grafici_.push(leggibile(zoom(new uPlot({ tzDate: TZ, width: larghezza, height: 150, legend: { show: false }, plugins: [lineaOra],
      scales: { x: { time: true }, mm: { range: (u, a, b) => [0, Math.max(2, b)] }, pc: { range: [0, 100] } },
      series: [{}, { label: 'mm', scale: 'mm', stroke: C.pioggia, fill: 'rgba(37,99,235,.55)', paths: barre, points: { show: false } },
        { label: 'prob', scale: 'pc', stroke: '#F59E0B', width: 1.5, points: { show: false } }],
      axes: [asseTempo, { scale: 'mm', stroke: C.asse, font: FONT_ASSI, grid: { stroke: C.griglia }, ticks: { stroke: C.griglia }, values: (u, vals) => vals.map(s => s + ' mm'), size: 50 },
        { scale: 'pc', side: 1, stroke: '#B45309', font: FONT_ASSI, grid: { show: false }, ticks: { stroke: C.griglia }, values: (u, vals) => vals.map(s => s + ' %'), size: 50 }],
      cursor: cursore(ore, { 1: C.pioggia, 2: '#F59E0B' }), hooks: { setCursor: [suCursore] } },
      datiP, $('grafico-p'))), ore, 'p', descriviP, quandoOra));
    // storico
    const s = v.storico;
    if (s && $('grafico-s')) {
      const oggi = r.giorni.find(g => g.rel === 0);
      const fine = oggi ? s.time.indexOf(oggi.data) : s.time.length;
      const i0 = Math.max(0, fine - 30);
      const xs = s.time.slice(i0, fine).map(d => sec(d));
      const assiS = [{ stroke: C.asse, font: FONT_ASSI, grid: { stroke: C.griglia }, ticks: { stroke: C.griglia }, values: (u, vals) => vals.map(t => { const d = new Date(t * 1000); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1); }) },
        { stroke: C.asse, font: FONT_ASSI, grid: { stroke: C.griglia }, ticks: { stroke: C.griglia }, values: (u, vals) => vals.map(t => t + '°C'), size: 50 },
        { scale: 'mm', side: 1, stroke: '#2563EB', font: FONT_ASSI, grid: { show: false }, ticks: { stroke: C.griglia }, values: (u, vals) => vals.map(t => t + ' mm'), size: 50 }];
      const datiS = [xs, s.precipitation_sum.slice(i0, fine), s.temperature_2m_max.slice(i0, fine), s.temperature_2m_min.slice(i0, fine)];
      const descriviS = i => voce('#EA580C', 'Max', conUnita(datiS[2][i], 1, '°C')) + voce('#2563EB', 'Min', conUnita(datiS[3][i], 1, '°C')) +
        voce('#93C5FD', 'Pioggia', conUnita(datiS[1][i], 1, 'mm'));
      grafici_.push(leggibile(new uPlot({ tzDate: TZ, width: larghezza, height: 170, legend: { show: false }, axes: assiS,
        scales: { x: { time: true }, mm: { range: (u, a, b) => [0, Math.max(5, b)] } },
        series: [{}, { label: 'mm', scale: 'mm', stroke: '#93C5FD', fill: 'rgba(147,197,253,.6)', paths: barre, points: { show: false } },
          { label: 'max', stroke: '#EA580C', width: 1.5, points: { show: false } }, { label: 'min', stroke: '#2563EB', width: 1.5, points: { show: false } }],
        cursor: cursore(gruppo('giorni'), { 1: '#60A5FA', 2: '#EA580C', 3: '#2563EB' }), hooks: { setCursor: [suCursore] } },
        datiS, $('grafico-s')), gruppo('giorni'), 's', descriviS, quandoGiorno));
    }
  }
  // differenza tra l'ora del posto e UTC (i tempi del servizio sono in ora locale)
  function orarioPosto(v) { return ((v.r && v.r.utcOffset) || 0) * 1000; }

  // Ridisegna la scheda aperta (es. se cambia il giorno) senza riscaricare.
  // (anche senza rete: si usa la scheda che si sta guardando, pure se è quella vecchia salvata)
  function aggiorna(ctx) {
    if (!aperta) return false;
    aperta.ctx = ctx;
    const v = aperta.v || pronte.get(chiave(aperta.luogo));
    if (v) {
      const p = $('pannello'), su = p.scrollTop;
      disegna(aperta.luogo, ctx, v);
      p.scrollTop = su; // cambiando giorno si resta dove si era
      aggiungiExtra(aperta.luogo, v);
    }
    return true;
  }

  return { apri, aggiorna, chiudi, aperta: () => aperta, MODELLI_TUTTI, RAPPRESENTANTI, modelliPer };
})();
