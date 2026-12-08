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

  // Maglia dei modelli in km (9/12/2026). Dentro una famiglia il modello a maglie più fitte conta di più: peso 1/√km
  // (1 km → 1; 7 km → 0,38; 25 km → 0,2). In montagna i modelli fini sbagliano meno (PIANO, "Montagna", punto 3).
  const KM = { icon_global: 13, icon_eu: 7, icon_d2: 2, italia_meteo_arpae_icon_2i: 2.2, meteoswiss_icon_ch1: 1, meteoswiss_icon_ch2: 2, icon_seamless: 7,
    ecmwf_ifs: 9, ecmwf_ifs025: 25, ecmwf_aifs025_single: 25, meteofrance_arpege_europe: 11, meteofrance_arome_france: 2.5, meteofrance_arome_france_hd: 1.5,
    meteofrance_seamless: 11, knmi_harmonie_arome_europe: 5.5, dmi_harmonie_arome_europe: 2, knmi_seamless: 5.5, gfs_global: 13, gfs_seamless: 13,
    ukmo_global_deterministic_10km: 10, ukmo_seamless: 10, ukmo_uk_deterministic_2km: 2, gem_global: 15, gem_seamless: 15, jma_gsm: 55, cma_grapes_global: 15 };
  // Regole della pioggia (9/12/2026). Valori di partenza; la pagella della pioggia (dati/verifica/pioggia.json, rifatta ogni
  // mattina su GitHub confrontando le previsioni passate con la pioggia misurata) le aggiorna da sola: MR.previsione.impostaRegole.
  //   pesoRisoluzione: dentro la famiglia i modelli fini contano di più
  //   pesiFamiglie:    peso di ogni famiglia per la pioggia (null = tutte uguali)
  //   sogliaOra:       un'ora è "di pioggia" se la danno almeno questa % di famiglie (o di scenari)
  //   sogliaSimbolo:   una fascia o un giorno mostra la pioggia se la probabilità è almeno questa %
  // misuraAffidabilita / sogliaAlta / sogliaBassa (9/12/2026): scelte dalla pagella dell'affidabilità (dati/verifica/affidabilita.json)
  const REGOLE = { pesoRisoluzione: true, pesiFamiglie: null, sogliaOra: 50, sogliaSimbolo: 40, fonte: 'valori di partenza',
    misuraAffidabilita: 'media', sogliaAlta: 1.5, sogliaBassa: 3, fonteAffidabilita: 'valori di partenza' };
  function impostaRegole(j) {
    if (!j || typeof j !== 'object') return;
    if (typeof j.pesoRisoluzione === 'boolean') REGOLE.pesoRisoluzione = j.pesoRisoluzione;
    if (j.pesiFamiglie && typeof j.pesiFamiglie === 'object') REGOLE.pesiFamiglie = j.pesiFamiglie;
    if (Number.isFinite(j.sogliaOra)) REGOLE.sogliaOra = j.sogliaOra;
    if (Number.isFinite(j.sogliaSimbolo)) REGOLE.sogliaSimbolo = j.sogliaSimbolo;
    if (j.aggiornato && (typeof j.pesoRisoluzione === 'boolean' || Number.isFinite(j.sogliaSimbolo))) REGOLE.fonte = 'pagella della pioggia del ' + j.aggiornato;
    if (['famiglie', 'scenari', 'media'].includes(j.misuraAffidabilita)) REGOLE.misuraAffidabilita = j.misuraAffidabilita;
    if (Number.isFinite(j.sogliaAlta) && Number.isFinite(j.sogliaBassa) && j.sogliaAlta > 0 && j.sogliaBassa > j.sogliaAlta) {
      REGOLE.sogliaAlta = j.sogliaAlta; REGOLE.sogliaBassa = j.sogliaBassa;
      if (j.aggiornato) REGOLE.fonteAffidabilita = 'pagella dell’affidabilità del ' + j.aggiornato;
    }
  }
  // Scarto tra le famiglie (9/12/2026): con 5 o più famiglie si lasciano fuori la più calda e la più fredda, così un solo
  // modello "strano" non fa crollare l'affidabilità; con meno famiglie si guarda tutta la distanza.
  function scartoRobusto(vals) {
    const v = vals.filter(x => x !== null && x !== undefined && !Number.isNaN(x)).sort((a, b) => a - b);
    if (v.length < 2) return null;
    return v.length >= 5 ? v[v.length - 2] - v[1] : v[v.length - 1] - v[0];
  }
  // scarto che conta, secondo la misura scelta dalla pagella (famiglie, scenari o media dei due)
  function scartoGiorno(fam, ens) {
    const c = x => x !== null && x !== undefined && !Number.isNaN(x);
    const m = REGOLE.misuraAffidabilita;
    if (m === 'scenari' && c(ens)) return ens;
    if (m === 'media' && c(ens) && c(fam)) return (fam + ens) / 2;
    return c(fam) ? fam : null;
  }
  function livelloAffidabilita(scarto) {
    return scarto === null || scarto === undefined ? null : scarto < REGOLE.sogliaAlta ? 'alta' : scarto <= REGOLE.sogliaBassa ? 'media' : 'bassa';
  }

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

  // Valore di ogni famiglia all'ora i: media dei suoi modelli, pesata con la maglia. f(modello, i) -> numero o null.
  const pesoModello = m => (REGOLE.pesoRisoluzione ? 1 / Math.sqrt(KM[m.id] || 10) : 1);
  const pesoFamiglia = nome => (REGOLE.pesiFamiglie && ok(REGOLE.pesiFamiglie[nome]) ? REGOLE.pesiFamiglie[nome] : 1);
  function valoriFamiglie(mod, i, f) {
    const perF = new Map();
    for (const m of mod) {
      const v = f(m, i);
      if (!ok(v)) continue;
      const w = pesoModello(m), x = perF.get(m.famiglia) || { s: 0, w: 0 };
      x.s += v * w; x.w += w; perF.set(m.famiglia, x);
    }
    return [...perF].map(([nome, x]) => ({ nome, v: x.s / x.w }));
  }
  // Media per famiglie (prima dentro ogni famiglia, poi tra le famiglie). pesata: usa i pesi delle famiglie per la pioggia.
  function perFamiglie(mod, i, f, pesata) {
    let s = 0, w = 0;
    for (const x of valoriFamiglie(mod, i, f)) { const p = pesata ? pesoFamiglia(x.nome) : 1; s += x.v * p; w += p; }
    return w ? s / w : null;
  }
  // Pioggia dell'ora (9/12/2026): la media delle quantità "spalma" la pioggia (una famiglia su 7 con 3 mm fa 0,4 mm ovunque).
  // Si tiene anche la quota di famiglie che danno pioggia (PF, 0–1) e quanta ne danno quelle (Pse, mm se piove).
  function pioggiaFamiglie(mod, i) {
    const fam = valoriFamiglie(mod, i, valore('P'));
    let w = 0, wb = 0, sb = 0;
    for (const x of fam) { const p = pesoFamiglia(x.nome); w += p; if (x.v >= SOGLIA_PIOGGIA) { wb += p; sb += x.v * p; } }
    return { PF: w ? wb / w : null, Pse: wb ? sb / wb : null, fam: fam.map(x => [x.nome, x.v]) };
  }
  // Nuvole: valore centrale tra le famiglie (mediana). La media di "sereno" e "coperto" darebbe un "nuvoloso" che nessuno prevede.
  function medianaFamiglie(mod, i, f) {
    const v = valoriFamiglie(mod, i, f).map(x => x.v).sort((a, b) => a - b);
    if (!v.length) return null;
    const k = (v.length - 1) / 2;
    return (v[Math.floor(k)] + v[Math.ceil(k)]) / 2;
  }
  // Un'ora è "di pioggia" se la danno almeno sogliaOra % degli scenari (se ci sono) o delle famiglie di modelli.
  function bagnataOra(o) {
    if (ok(o.eP)) return o.eP >= REGOLE.sogliaOra;
    if (ok(o.PF)) return o.PF * 100 >= REGOLE.sogliaOra;
    return ok(o.P) && o.P >= SOGLIA_PIOGGIA;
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

  // Ensemble (scenari): dal 9/12/2026 più modelli insieme (ECMWF 51, ICON 40, GFS 31; sulle Alpi anche ICON-D2 20 e
  // ICON svizzero 21 per i primi giorni). Ogni modello è un "sistema": la probabilità è la media tra i sistemi della quota
  // di scenari con pioggia, così il modello con più scenari non pesa di più. Temperature: tutti gli scenari insieme.
  // Nomi delle colonne: precipitation[_memberNN][_sistema] (senza sistema se è stato chiesto un solo modello).
  function membriEnsemble(ens, tempi) {
    if (!ens || !ens.hourly) return null;
    const h = ens.hourly, pos = new Map(h.time.map((t, i) => [t, i]));
    const sist = new Map();
    for (const k of Object.keys(h)) {
      const m = k.match(/^(temperature_2m|precipitation)(?:_member\d+)?(?:_(.+))?$/);
      if (!m || !Array.isArray(h[k])) continue;
      const nome = m[2] || 'ensemble', x = sist.get(nome) || { T: [], P: [] };
      x[m[1] === 'precipitation' ? 'P' : 'T'].push(h[k]);
      sist.set(nome, x);
    }
    if (!sist.size) return null;
    const nomi = [...sist.keys()];
    return {
      membri: nomi.reduce((n, s) => n + Math.max(sist.get(s).T.length, sist.get(s).P.length), 0), sistemi: nomi,
      // temperatura di ogni scenario allineata alle ore della scheda (per lo scarto delle massime del giorno)
      serieT: nomi.map(nome => ({ s: nome, T: sist.get(nome).T.map(c => tempi.map(t => { const j = pos.get(t); return j === undefined ? null : c[j]; })) })),
      ora: tempi.map(t => {
        const j = pos.get(t);
        if (j === undefined) return null;
        const T = [], S = [];
        for (const nome of nomi) {
          const x = sist.get(nome);
          for (const c of x.T) if (ok(c[j])) T.push(c[j]);
          const P = x.P.map(c => c[j]);
          if (P.filter(ok).length >= 5) S.push({ s: nome, P });
        }
        return T.length || S.length ? { T, S } : null;
      }),
    };
  }
  // quota (0–100) di scenari con pioggia, media tra i sistemi; test(valori di un sistema) -> quota 0–1 o null
  function mediaSistemi(liste, test) {
    const q = liste.map(test).filter(ok);
    return q.length ? q.reduce((a, b) => a + b, 0) / q.length * 100 : null;
  }

  function riassumi(risposta, punto, modelli, opzioni) {
    opzioni = opzioni || {};
    const tempi = risposta.hourly.time;
    const mod = serieModelli(risposta, punto, modelli);
    const ens = membriEnsemble(opzioni.ensemble, tempi);
    const n = tempi.length;
    const ora = [];
    for (let i = 0; i < n; i++) {
      const pf = pioggiaFamiglie(mod, i);
      const o = {
        T: perFamiglie(mod, i, valore('T')), P: perFamiglie(mod, i, valore('P'), true), PF: pf.PF, Pse: pf.Pse, fam: pf.fam,
        C: medianaFamiglie(mod, i, valore('C')), PP: perFamiglie(mod, i, valore('PP')),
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
        o.eP = mediaSistemi(e.S, x => { const p = x.P.filter(ok); return p.length ? p.filter(v => v >= SOGLIA_PIOGGIA).length / p.length : null; });
        o.ePs = e.S;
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
        // completa: dati in almeno 20 ore delle 24 (un modello che finisce a metà giornata darebbe una "massima" della notte)
        return { nome, max: v.length ? Math.max(...v) : null, min: v.length ? Math.min(...v) : null, modelli: delGruppo.filter(m => m.T && idx.some(i => ok(m.T[i]))).length, completa: v.length >= 20 };
      }).filter(f => f.max !== null);
      const scartoFam = scartoRobusto(famiglie.filter(f => f.completa).map(f => f.max));
      // scenari: per ogni sistema 90° meno 10° percentile delle massime dei suoi scenari (giorno completo), media tra i sistemi
      let scartoEns = null;
      if (ens && ens.serieT) {
        const sp = [];
        for (const x of ens.serieT) {
          const mx = x.T.map(c => { const v = idx.map(i => c[i]).filter(ok); return v.length >= 20 ? Math.max(...v) : null; }).filter(ok);
          if (mx.length >= 10) sp.push(percentile(mx, 0.9) - percentile(mx, 0.1));
        }
        if (sp.length) scartoEns = sp.reduce((a, b) => a + b, 0) / sp.length;
      }
      const scarto = scartoGiorno(scartoFam, scartoEns);
      const giorno = {
        data, rel,
        tmin: Tg.length ? Math.min(...Tg) : null, tmax: Tg.length ? Math.max(...Tg) : null,
        famiglie, scarto, scartoFam, scartoEns,
        affidabilita: livelloAffidabilita(scarto),
        mm: idx.reduce((x, i) => x + (ora[i].P || 0), 0),
      };
      giorno.giornata = fascia(ora, idx, GIORNATA, rel < 0, !!punto.e);
      giorno.giornata.tmin = giorno.tmin; giorno.giornata.tmax = giorno.tmax;
      giorno.fasce = FASCE.map(f => fascia(ora, idx, f, rel < 0, !!punto.e));
      giorno.simbolo = fascia(ora, idx, GIORNO_INTERO, rel < 0, !!punto.e).simbolo;
      // probabilità di almeno 1 mm nel giorno: per ogni sistema la quota di scenari col totale del giorno ≥ 1 mm
      // (solo i sistemi che coprono almeno 20 ore del giorno), poi la media tra i sistemi
      if (ens && rel >= 0) {
        const tot = new Map();
        idx.forEach(i => { for (const x of (ora[i].ePs || [])) { const t = tot.get(x.s) || { ore: 0, mm: new Array(x.P.length).fill(0) }; t.ore++; x.P.forEach((v, k) => { if (ok(v)) t.mm[k] += v; }); tot.set(x.s, t); } });
        giorno.prob1mm = mediaSistemi([...tot.values()].filter(t => t.ore >= 20), t => t.mm.filter(x => x >= 1).length / t.mm.length);
      }
      if (opzioni.dettaglio) Object.assign(giorno, dettaglioGiorno(ora, idx));
      giorni.push(giorno);
    }
    const r = {
      giorni, quotaServizio: risposta.elevation, modelliInUso: mod.filter(m => m.T && m.T.some(ok)).length,
      famiglieInUso: famiglieNomi.length, ensemble: ens ? ens.membri : 0, ensembleSistemi: ens ? ens.sistemi : [], utcOffset: risposta.utc_offset_seconds,
      regole: Object.assign({}, REGOLE),
    };
    if (opzioni.dettaglio) {
      r.tempi = tempi;
      r.ore = ora.map(o => { const c = Object.assign({}, o); delete c.ePs; delete c.fam; return c; });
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
    const prob = ok(o.eP) ? o.eP : ok(o.PP) ? o.PP : ok(o.PF) ? o.PF * 100 : null;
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
    const piovose = ore.filter(bagnataOra).length;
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
    // senza scenari (9/12/2026): probabilità che piova almeno in un'ora della fascia = quota (pesata) di famiglie di modelli
    // che in quella fascia danno pioggia. Prima era la probabilità dell'ora peggiore, che sottostima (4 ore al 30% fanno di più).
    // Servono almeno 4 famiglie; se no resta la probabilità già pronta dei modelli.
    if (!passato && ore.length && ore.every(o => o.fam)) {
      const bagnate = new Map();
      for (const o of ore) for (const [nome, v] of o.fam) bagnate.set(nome, (bagnate.get(nome) || false) || v >= SOGLIA_PIOGGIA);
      if (bagnate.size >= 4) {
        let w = 0, wb = 0;
        for (const [nome, b] of bagnate) { const p = pesoFamiglia(nome); w += p; if (b) wb += p; }
        s.prob = wb / w * 100; s.probFonte = 'modelli';
      }
    }
    // con gli scenari: per ogni sistema la quota di scenari con pioggia almeno in un'ora della fascia, poi la media tra i sistemi
    if (!passato && ore.length && ore.every(o => o.ePs)) {
      const nomi = ore[0].ePs.map(x => x.s).filter(n => ore.every(o => o.ePs.some(x => x.s === n)));
      const q = mediaSistemi(nomi, n => {
        const liste = ore.map(o => o.ePs.find(x => x.s === n).P);
        let si = 0, validi = 0;
        for (let k = 0; k < liste[0].length; k++) {
          const v = liste.map(m => m[k]).filter(ok);
          if (!v.length) continue;
          validi++; if (v.some(x => x >= SOGLIA_PIOGGIA)) si++;
        }
        return validi ? si / validi : null;
      });
      if (ok(q)) { s.prob = q; s.probFonte = 'ensemble'; }
    }
    // la fascia "è di pioggia" se la probabilità arriva alla soglia del simbolo (nel passato: se c'è almeno un'ora di pioggia)
    s.bagnato = ok(s.prob) ? s.prob >= REGOLE.sogliaSimbolo : piovose >= 1;
    if (ore.length && ore[0].V !== undefined) {
      s.vMax = massimo(ore.map(o => o.V)); s.rMax = massimo(ore.map(o => o.R));
      s.taMin = minimo(ore.map(o => o.TA)); s.taMax = massimo(ore.map(o => o.TA));
    }
    s.simbolo = simbolo(s);
    const vv = valuta(s);
    s.voto = vv.voto; s.motivi = vv.motivi;
    return s;
  }

  // Simbolo ricavato dai valori. Pioggia se la fascia "è di pioggia" (probabilità almeno alla soglia del simbolo, 40% di
  // partenza); rovesci se le ore di pioggia sono meno di un terzo (anche nessuna ora sicura: pioggia sparsa).
  function simbolo(s) {
    if (s.tmedia === null) return 'nessun-dato';
    const bagnato = s.bagnato !== undefined ? s.bagnato : s.orePioggia >= 1 && (s.prob === null || s.prob >= 30);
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
    const piove = bagnataOra(o) ? 1 : 0;
    return simbolo({ tmedia: ok(o.T) ? o.T : null, orePioggia: piove, frazionePioggia: piove, prob: ok(prob) ? prob : null, bagnato: !!piove,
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
    // dal 9/12/2026: conta se la fascia "è di pioggia"; pioggia sparsa (nessuna ora sicura) toglie comunque 2 punti
    const conta = s.bagnato !== undefined ? s.bagnato : (s.prob === null || s.prob === undefined || s.prob >= 30) && s.frazionePioggia > 0;
    togli('pioggia', !conta ? 0 : s.frazionePioggia > 0.5 ? 6 : s.frazionePioggia > 0.25 ? 4 : 2);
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

  return { riassumi, valuta, voto, SOGLIE_VOTO, NOMI_VOTO, oraBuona, finestreGiorno, SOGLIE_FINESTRA, FASCE, GIORNATA, ariaLibera, aQuota, zeroDaLivelli, ventoFreddo, percentile, simboloOra,
    bagnataOra, impostaRegole, REGOLE, KM, livelloAffidabilita, scartoGiorno };
})();
