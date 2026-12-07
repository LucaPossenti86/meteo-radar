// MOTORE · ricerca località: prima le mete e i capoluoghi di tutti i paesi pronti, poi l'indice GeoNames d'Italia
// (paesi, frazioni, cime, passi, rifugi, laghi), poi il servizio di Open-Meteo per l'estero; OpenStreetMap solo a richiesta.
// Niente disegno: le funzioni restituiscono elenchi di risultati {p (più basso = migliore), l (il luogo), dove, tipo}.
// Ricavato da js/ricerca.js di Meteo Radar v38 (7/12/2026).
window.MR = window.MR || {};

MR.ricerca = (function () {
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'");
  const TIPI = { R: 'capoluogo di regione', P: 'capoluogo di provincia', M: 'meta', C: 'città', K: 'cima', S: 'passo' };
  const URL_SERVIZIO = 'https://geocoding-api.open-meteo.com/v1/search';
  // OpenStreetMap (Nominatim): solo a richiesta, con un pulsante (le sue regole non permettono la ricerca mentre scrivi)
  const URL_OSM = 'https://nominatim.openstreetmap.org/search';
  const TIPI_OSM = {
    alpine_hut: 'rifugio', wilderness_hut: 'bivacco', camp_site: 'campeggio', viewpoint: 'punto panoramico',
    peak: 'cima', volcano: 'cima', ridge: 'cresta', saddle: 'passo', mountain_pass: 'passo', glacier: 'ghiacciaio', water: 'lago',
    city: 'città', town: 'città', village: 'paese', hamlet: 'località', isolated_dwelling: 'località', locality: 'località', suburb: 'quartiere',
    administrative: 'comune', municipality: 'comune',
  };
  const CATEGORIE_OSM = ['place', 'natural', 'tourism', 'mountain_pass', 'boundary'];
  let indice = null, caricando = null;

  // gli elenchi (città, mete, cime, passi) di tutti i paesi pronti: sono piccoli, si caricano alla prima ricerca
  let elenchi = null;
  function caricaElenchi() {
    if (!elenchi) {
      const pronti = MR.paesi.features.filter(f => f.properties.pronto).map(f => f.properties.iso);
      elenchi = Promise.all(pronti.filter(iso => !(MR.luoghi && MR.luoghi[iso])).map(iso => new Promise(ok => {
        const src = 'dati/luoghi/' + iso + '.js?d=1';
        if (document.querySelector('script[src="' + src + '"]')) return ok();
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => { (MR.luoghi[iso] || []).forEach(l => { l.paese = iso; }); ok(); };
        s.onerror = () => ok();
        document.head.appendChild(s);
      })));
    }
    return elenchi;
  }

  function caricaIndice() {
    caricaElenchi();
    if (indice) return Promise.resolve(indice);
    if (!caricando) {
      caricando = new Promise((ok, ko) => {
        const s = document.createElement('script');
        s.src = 'dati/cerca_IT.js?d=2'; // indice con i nomi italiani (Milano, Torino... invece di Milan, Turin)
        s.onload = () => {
          const c = MR.cerca.IT;
          const righe = c.righe.split('\n');
          indice = { regioni: c.regioni, righe, nomi: righe.map(r => norm(r.slice(0, r.indexOf('|')))) };
          ok(indice);
        };
        s.onerror = () => ko(new Error('indice di ricerca non trovato'));
        document.head.appendChild(s);
      });
    }
    return caricando;
  }

  // 0 = il nome comincia così, 1 = una parola del nome comincia così, 2 = contiene; null = no
  function punteggio(nome, q, parole) {
    if (nome.startsWith(q)) return 0;
    const pezzi = nome.split(/[\s\-'/]+/);
    if (parole.every(p => pezzi.some(x => x.startsWith(p)))) return 1;
    if (nome.includes(q)) return 2;
    return null;
  }
  const nomePaese = iso => { const f = MR.paesi && MR.paesi.features.find(x => x.properties.iso === iso); return f ? f.properties.nome : iso; };
  const vicini = (a, b) => Math.abs(a.la - b.la) < 0.03 && Math.abs(a.lo - b.lo) < 0.04;

  function cercaLocale(testo) {
    const q = norm(testo.trim()), parole = q.split(/\s+/).filter(Boolean);
    const trovati = [];
    // 1. le nostre mete e i capoluoghi, di tutti i paesi già caricati
    for (const [iso, lista] of Object.entries(MR.luoghi || {})) {
      const paese = iso === 'IT' ? '' : ' · ' + nomePaese(iso);
      for (const l of lista) {
        const p = punteggio(norm(l.n), q, parole);
        if (p !== null) trovati.push({ p: p - 1.2, l, dove: l.r + (l.p ? ' · ' + l.p : '') + paese, tipo: TIPI[l.t] + (l.s && l.s !== TIPI[l.t] ? ' (' + l.s + ')' : '') });
      }
    }
    // 2. l'indice d'Italia (già in ordine di abitanti)
    if (indice) {
      let presi = 0;
      for (let i = 0; i < indice.nomi.length && presi < 60; i++) {
        const p = punteggio(indice.nomi[i], q, parole);
        if (p === null) continue;
        const [n, la, lo, quota, reg, prov, tipo, ab] = indice.righe[i].split('|');
        const l = {
          n, la: +la, lo: +lo, r: indice.regioni[+reg], p: prov, t: 'G', s: tipo || (+ab >= 15000 ? 'città' : +ab > 0 ? 'paese' : 'località'), paese: 'IT',
        };
        if (quota !== '') l.q = +quota;
        // posto esposto: cime, monti e passi alti, rifugi molto alti
        if (((tipo === 'cima' || tipo === 'monte' || tipo === 'passo' || tipo === 'colle') && l.q >= 1500) || (tipo === 'rifugio' && l.q >= 2000)) l.e = 1;
        if (trovati.some(x => norm(x.l.n) === indice.nomi[i] && vicini(x.l, l))) continue;
        trovati.push({ p, l, dove: l.r + (prov ? ' · ' + prov : ''), tipo: l.s, ab: +ab });
        presi++;
      }
    }
    trovati.sort((a, b) => a.p - b.p || (b.ab || 0) - (a.ab || 0));
    return trovati.slice(0, 10);
  }

  async function cercaServizio(testo) {
    const r = await fetch(URL_SERVIZIO + '?' + new URLSearchParams({ name: testo, count: 10, language: 'it', format: 'json' }));
    if (!r.ok) return [];
    const j = await r.json();
    return (j.results || []).filter(x => x.country_code !== 'IT').map(x => ({
      p: 3, dove: [x.admin1, x.country].filter(Boolean).join(' · '), tipo: x.feature_code && x.feature_code.startsWith('PPL') ? 'paese' : 'località',
      l: { n: x.name, la: +x.latitude.toFixed(4), lo: +x.longitude.toFixed(4), q: typeof x.elevation === 'number' ? Math.round(x.elevation) : undefined,
        r: [x.admin1, x.country].filter(Boolean).join(', '), p: '', t: 'G', s: 'estero', paese: x.country_code },
    }));
  }

  async function cercaOsm(testo) {
    const r = await fetch(URL_OSM + '?' + new URLSearchParams({ q: testo, format: 'jsonv2', limit: 15, 'accept-language': 'it', addressdetails: 1, extratags: 1 }));
    if (!r.ok) throw new Error('OpenStreetMap non risponde');
    const j = await r.json();
    return j.filter(x => CATEGORIE_OSM.includes(x.category) && (x.category !== 'tourism' || TIPI_OSM[x.type]) && (x.category !== 'boundary' || x.type === 'administrative'))
      .map(x => {
        const a = x.address || {}, ex = x.extratags || {};
        const tipo = TIPI_OSM[x.type] || TIPI_OSM[x.addresstype] || 'località';
        const ele = parseFloat(String(ex.ele || '').replace(',', '.'));
        const paese = (a.country_code || '').toUpperCase();
        const reg = a.state || a.region || a.county || '';
        const l = { n: x.name || String(x.display_name).split(',')[0], la: +(+x.lat).toFixed(4), lo: +(+x.lon).toFixed(4), r: reg, p: '', t: 'G', s: tipo };
        if (/^[A-Z]{2}$/.test(paese)) l.paese = paese;
        if (Number.isFinite(ele)) l.q = Math.round(ele);
        if ((['cima', 'cresta', 'passo'].includes(tipo) && l.q >= 1500) || (['rifugio', 'bivacco'].includes(tipo) && l.q >= 2000)) l.e = 1;
        return { p: 4, l, dove: [reg, paese && paese !== 'IT' ? a.country : ''].filter(Boolean).join(' · ') || 'OpenStreetMap', tipo: tipo + ' · OpenStreetMap' };
      });
  }

  // Ricerca completa mentre si scrive: locale subito, poi (da 3 lettere) anche l'estero. Restituisce l'elenco finale.
  // OpenStreetMap NON si interroga qui: le sue regole chiedono di farlo solo a richiesta (vedi aggiungiOsm).
  async function cerca(testo) {
    if (testo.trim().length < 2) return [];
    try { await caricaIndice(); } catch (e) { /* si va avanti senza indice */ }
    await caricaElenchi();
    let lista = cercaLocale(testo);
    if (testo.trim().length >= 3) {
      try {
        const estero = await cercaServizio(testo.trim());
        lista = lista.concat(estero.filter(e => !lista.some(x => vicini(x.l, e.l)))).slice(0, 14);
      } catch (e) { /* senza rete: solo i risultati italiani */ }
    }
    return lista;
  }
  // aggiunge a un elenco i risultati di OpenStreetMap (da chiamare solo quando lo chiedi tu)
  async function aggiungiOsm(testo, lista) {
    const nuovi = await cercaOsm(testo.trim());
    return (lista || []).concat(nuovi.filter(n => !(lista || []).some(x => vicini(x.l, n.l)))).slice(0, 25);
  }

  return { cerca, cercaLocale, cercaServizio, cercaOsm, aggiungiOsm, caricaIndice, caricaElenchi, norm };
})();
