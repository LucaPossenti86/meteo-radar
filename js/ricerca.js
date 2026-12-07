// Ricerca località: prima le nostre mete e i capoluoghi, poi l'indice GeoNames d'Italia
// (paesi, frazioni, cime, passi, rifugi, laghi), poi il servizio di Open-Meteo per l'estero.
window.MR = window.MR || {};

MR.ricerca = (function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
  let indice = null, caricando = null, ctx = null, risultati = [], scelto = -1, timer = null, ultima = '';

  // gli elenchi (città, mete, cime, passi) di tutti i paesi pronti: sono piccoli, si caricano alla prima ricerca
  let elenchi = null;
  function caricaElenchi() {
    if (!elenchi) {
      const pronti = MR.paesi.features.filter(f => f.properties.pronto).map(f => f.properties.iso);
      elenchi = Promise.all(pronti.filter(iso => !(MR.luoghi && MR.luoghi[iso])).map(iso => new Promise(ok => {
        const src = 'dati/luoghi/' + iso + '.js?v=37';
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
        s.src = 'dati/cerca_IT.js?v=2'; // indice con i nomi italiani (Milano, Torino... invece di Milan, Turin)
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
  let osmTesto = null; // la ricerca su OpenStreetMap già fatta per questo testo
  async function cercaSuOsm() {
    const testo = ultima.trim();
    if (testo.length < 3) return;
    osmTesto = testo;
    const prima = risultati;
    mostra(prima, true);
    let nuovi = [], errore = '';
    try { nuovi = await cercaOsm(testo); } catch (e) { errore = 'OpenStreetMap non risponde ora.'; }
    if (ultima.trim() !== testo) return;
    const lista = prima.concat(nuovi.filter(n => !prima.some(x => vicini(x.l, n.l)))).slice(0, 25);
    mostra(lista, false, errore || (nuovi.length ? '' : 'Nemmeno OpenStreetMap conosce questo nome. Prova col nome completo, o tieni premuto sulla mappa.'));
  }

  async function cerca(testo) {
    ultima = testo;
    if (osmTesto !== testo.trim()) osmTesto = null;
    if (testo.trim().length < 2) { mostra([]); return; }
    if (!indice) { mostra(cercaLocale(testo), true); try { await caricaIndice(); } catch (e) { /* si va avanti senza */ } }
    await caricaElenchi();
    if (testo !== ultima) return;
    let lista = cercaLocale(testo);
    mostra(lista, testo.trim().length >= 3);
    if (testo.trim().length >= 3) {
      try {
        const estero = await cercaServizio(testo.trim());
        if (testo !== ultima) return;
        lista = lista.concat(estero.filter(e => !lista.some(x => vicini(x.l, e.l)))).slice(0, 14);
      } catch (e) { /* senza rete: solo i risultati italiani */ }
      mostra(lista);
    }
  }

  function mostra(lista, attesa, nota) {
    risultati = lista; scelto = lista.length ? 0 : -1;
    const box = $('risultati');
    const corto = ultima.trim().length < 2;
    box.hidden = corto && !lista.length;
    if (corto && !lista.length) { box.innerHTML = ''; return; }
    // in fondo: per i posti che il nostro elenco non conosce (rifugi, bivacchi, località piccole)
    const osm = !attesa && ultima.trim().length >= 3 && osmTesto !== ultima.trim()
      ? '<button type="button" role="option" aria-selected="false" class="cerca-osm" id="cerca-osm"><span class="nome">Non lo trovi? Cerca su OpenStreetMap</span><span class="nota">rifugi, bivacchi, cime e località piccole · usa il nome completo</span></button>' : '';
    box.innerHTML = lista.map((x, i) => '<button type="button" role="option" data-i="' + i + '" aria-selected="' + (i === scelto) + '">' +
      '<span class="nome">' + esc(x.l.n) + '</span><span class="nota">' + esc(x.dove) + ' · ' + esc(x.tipo) +
      (typeof x.l.q === 'number' ? ' · ' + x.l.q + ' m' : '') + '</span></button>').join('') +
      (!lista.length && !attesa && !nota ? '<div class="vuoto">Nessun risultato nel nostro elenco. Puoi anche tenere premuto sulla mappa (tasto destro sul PC) per scegliere un punto.</div>' : '') +
      (nota ? '<div class="vuoto">' + esc(nota) + '</div>' : '') +
      (attesa ? '<div class="vuoto"><span class="attesa piccola"></span> cerco ancora…</div>' : '') + osm;
    box.querySelectorAll('[data-i]').forEach(b => b.addEventListener('mousedown', e => { e.preventDefault(); apri(+b.dataset.i); }));
    const b = $('cerca-osm');
    if (b) b.addEventListener('mousedown', e => { e.preventDefault(); cercaSuOsm(); });
  }

  function apri(i) {
    const x = risultati[i];
    if (!x) return;
    $('cerca').value = '';
    ultima = ''; clearTimeout(timer); // una ricerca ancora in corso non riapre l'elenco dopo la scelta
    $('risultati').hidden = true;
    $('cerca').blur();
    ctx.apri(x.l);
  }

  function avvia(c) {
    ctx = c;
    const campo = $('cerca');
    campo.disabled = false;
    campo.placeholder = 'Cerca paese, cima, rifugio…';
    campo.addEventListener('focus', () => { caricaIndice().catch(() => null); if (campo.value) cerca(campo.value); });
    campo.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => cerca(campo.value), 200); });
    campo.addEventListener('blur', () => setTimeout(() => { $('risultati').hidden = true; }, 150));
    // un tocco fuori dalla ricerca chiude l'elenco
    document.addEventListener('pointerdown', e => { if (!e.target.closest('.ricerca-box')) $('risultati').hidden = true; });
    campo.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!risultati.length) return;
        scelto = (scelto + (e.key === 'ArrowDown' ? 1 : -1) + risultati.length) % risultati.length;
        $('risultati').querySelectorAll('[data-i]').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.i === scelto)));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (risultati.length) apri(scelto);
        else if ($('cerca-osm')) cercaSuOsm(); // niente nel nostro elenco: Invio cerca su OpenStreetMap
      }
      else if (e.key === 'Escape') { campo.value = ''; $('risultati').hidden = true; campo.blur(); }
    });
  }

  return { avvia, cercaLocale, caricaIndice, norm };
})();
