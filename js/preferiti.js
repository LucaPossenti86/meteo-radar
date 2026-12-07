// Preferiti: stellina, barra sempre visibile (oggi e domani, valore corretto dove c'è),
// rinomina e riordino, link con i preferiti, esporta/importa, punto scelto sulla mappa.
// I preferiti stanno solo nel browser (localStorage 'mr_preferiti').
window.MR = window.MR || {};

MR.preferiti = (function () {
  const CHIAVE = 'mr_preferiti', CHIAVE_EXPORT = 'mr_preferiti_esportati';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const gradi = v => ok(v) ? Math.round(v) + '°' : '–';
  const CAMPI = ['n', 'la', 'lo', 'q', 'e', 'r', 'p', 't', 's', 'paese'];
  // cerca un luogo negli elenchi di tutti i paesi già caricati
  function inElenco(prova) {
    for (const lista of Object.values(MR.luoghi || {})) { const l = lista.find(prova); if (l) return l; }
    return null;
  }
  let ctx = null;
  const oggetti = new Map(); // id -> luogo (sempre lo stesso oggetto, la mappa lo usa come chiave)

  // ------------------------------------------------ elenco
  function idDi(l) {
    const lista = MR.luoghi && MR.luoghi[l.paese || 'IT'];
    return (lista && lista.includes(l)) ? 'L:' + l.n + '|' + l.r : 'P:' + l.la.toFixed(4) + ',' + l.lo.toFixed(4);
  }
  function leggi() { try { return JSON.parse(localStorage.getItem(CHIAVE) || '[]'); } catch (e) { return []; } }
  function salva(a) {
    try { localStorage.setItem(CHIAVE, JSON.stringify(a)); } catch (e) { /* pieno */ }
    document.dispatchEvent(new CustomEvent('mr-preferiti'));
  }
  function compatto(l) { const o = {}; CAMPI.forEach(k => { if (l[k] !== undefined && l[k] !== null && l[k] !== '') o[k] = l[k]; }); return o; }
  // Un luogo arrivato da fuori (link o file): numeri dove servono numeri, testi corti, nient'altro.
  // Così un link preparato apposta non può infilare pezzi di pagina (o codice) nei preferiti.
  const TIPI_OK = ['R', 'P', 'G', 'M', 'C', 'K', 'S', 'X'];
  function pulito(x) {
    if (!x || typeof x !== 'object') return null;
    const la = Number(x.la), lo = Number(x.lo);
    if (typeof x.la !== 'number' || typeof x.lo !== 'number' || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
    const testo = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    const l = { n: testo(x.n, 80) || 'Posto', la, lo };
    if (typeof x.q === 'number' && Number.isFinite(x.q)) l.q = Math.round(x.q);
    if (x.e) l.e = 1;
    for (const k of ['r', 'p', 's']) { const v = testo(x[k], 80); if (v) l[k] = v; }
    l.t = TIPI_OK.includes(x.t) ? x.t : 'X';
    if (typeof x.paese === 'string' && /^[A-Z]{2}$/.test(x.paese)) l.paese = x.paese;
    return l;
  }
  // il luogo vero: per quelli dell'elenco è l'oggetto dell'elenco
  function luogo(p) {
    if (oggetti.has(p.id)) return oggetti.get(p.id);
    let l = null;
    if (p.id.startsWith('L:')) l = inElenco(x => 'L:' + x.n + '|' + x.r === p.id);
    if (!l) l = Object.assign({ paese: 'IT' }, p.l); // i preferiti di prima della fase 6 erano tutti in Italia
    oggetti.set(p.id, l);
    return l;
  }
  function contiene(l) { const id = idDi(l); return leggi().some(p => p.id === id); }
  function cambia(l) {
    const id = idDi(l);
    let a = leggi();
    if (a.some(p => p.id === id)) a = a.filter(p => p.id !== id);
    else { a.push({ id, nome: l.n, l: compatto(l) }); oggetti.set(id, l); }
    salva(a);
  }
  // il luogo è cambiato (es. ha preso la regione della mappa): si aggiorna la copia salvata
  function aggiornaCopia(l) {
    const id = idDi(l), a = leggi(), p = a.find(x => x.id === id);
    if (p) { p.l = compatto(l); salva(a); }
  }
  function tutti() { return leggi().map(p => ({ p, l: luogo(p) })); }
  // i preferiti che non sono nell'elenco dei luoghi, per disegnarli sulla mappa della loro regione
  function extraInRegione(regione, paese) {
    return tutti().filter(x => x.l.r === regione && (x.l.paese || 'IT') === paese && !(MR.luoghi[paese] || []).includes(x.l)).map(x => x.l);
  }
  // dopo aver caricato l'elenco di un altro paese: i preferiti di quel paese tornano a essere i luoghi dell'elenco
  function ricollega() {
    let cambiato = false;
    for (const p of leggi()) {
      if (!p.id.startsWith('L:')) continue;
      const l = inElenco(x => 'L:' + x.n + '|' + x.r === p.id);
      if (l && oggetti.get(p.id) !== l) { oggetti.set(p.id, l); cambiato = true; }
    }
    if (cambiato && ctx) aggiornaBarra(true);
  }

  // ------------------------------------------------ dati della barra
  async function datiBarra(l) {
    const ris = await MR.meteo.perPunti([l]);
    const m = ris.get(l);
    const out = { media: m ? m.r.giorni : null, corretti: null, riferimento: null };
    try {
      let quota = l.q;
      if (typeof quota !== 'number') quota = (await MR.quota.tipoPosto(l)).quota;
      const modelli = MR.scheda.modelliPer(l);
      const p = await MR.correzione.pagella(l, quota, modelli);
      // il valore corretto (verde) solo se ha imparato da una stazione vera, come nella scheda
      if (p && p.riferimento && ((p.riferimento.tipo === 'stazione' && (p.usa || p.usaMin || p.usaMax)) || (p.riferimento.estremi && (p.usaMin || p.usaMax)))) {
        const chiave = 'prefT1:' + l.la + ',' + l.lo + ',' + quota;
        let t = await MR.meteo.leggiMemoria(chiave);
        if (!t || Date.now() - t.ora > MR.meteo.VALIDITA_MS) {
          const j = await MR.meteo.richiesta(MR.meteo.URL_PREVISIONI, { latitude: l.la, longitude: l.lo, elevation: quota, hourly: 'temperature_2m',
            models: modelli.map(x => x[0]).join(','), forecast_days: 3, timezone: 'auto' }, modelli.length / 10);
          t = { ora: Date.now(), hourly: j.hourly };
          MR.meteo.scriviMemoria(chiave, t);
        }
        // minima e massima corrette come nella scheda (null dove la correzione non batte la media)
        const oggi = t.hourly.time[0].slice(0, 10);
        out.corretti = MR.correzione.estremi(p, t.hourly, oggi) || null;
        out.riferimento = p.riferimento;
      }
    } catch (e) { /* senza correzione si mostra la media */ }
    return out;
  }

  const dati = new Map(); // id -> dati della barra
  let aggiornando = false;
  async function aggiornaBarra(forza) {
    disegnaBarra();
    if (aggiornando) return;
    aggiornando = true;
    for (const { p, l } of tutti()) {
      const d = dati.get(p.id);
      if (!forza && d && Date.now() - d.ora < MR.meteo.VALIDITA_MS) continue;
      try { dati.set(p.id, Object.assign({ ora: Date.now() }, await datiBarra(l))); } catch (e) { /* si riprova al prossimo giro */ }
      disegnaBarra();
    }
    aggiornando = false;
  }

  function giornoBreve(d, rel, etichetta) {
    if (!d.media) return '';
    const g = d.media.find(x => x.rel === rel);
    if (!g) return '';
    const c = d.corretti && d.corretti[g.data];
    const cx = !!(c && ok(c.tmax)), cn = !!(c && ok(c.tmin));
    const max = cx ? c.tmax : g.tmax, min = cn ? c.tmin : g.tmin;
    return '<span class="giorno-breve" title="' + etichetta + (cx || cn ? ': valore corretto' : ': media dei modelli') + '"><span class="et">' + etichetta + '</span>' +
      MR.simboli.svg(g.giornata.simbolo, false, 20) + '<b class="' + (cx ? 'corr' : '') + '">' + gradi(max) + '</b><span class="nota' + (cn ? ' corr' : '') + '">' + gradi(min) + '</span></span>';
  }

  function disegnaBarra() {
    const box = $('preferiti');
    if (!box) return;
    const lista = tutti();
    const promemoria = daRicordare();
    // senza preferiti la striscia sparisce: resta il bottone ☆ nella barra in alto (spiega come aggiungerli)
    box.classList.toggle('vuota', !lista.length);
    const apri = $('pref-apri');
    if (apri) { apri.hidden = !!lista.length; apri.onclick = () => ctx.gestisci(); }
    box.innerHTML = '<span class="titolo-pref">★ Preferiti</span>' +
      (lista.length ? lista.map(({ p, l }, i) => {
        const d = dati.get(p.id);
        return '<button type="button" class="pref" data-i="' + i + '"><span class="nome">' + esc(p.nome) + '</span>' +
          (d ? giornoBreve(d, 0, 'oggi') + giornoBreve(d, 1, 'domani') : '<span class="attesa piccola"></span>') + '</button>';
      }).join('') : '<span class="nota">Nessun preferito: apri un luogo e premi ☆, oppure tieni premuto sulla mappa.</span>') +
      '<button type="button" class="bottone-piccolo" id="pref-gestisci">' + (promemoria ? '● ' : '') + 'Gestisci</button>';
    box.querySelectorAll('.pref').forEach(b => b.addEventListener('click', () => ctx.apri(lista[+b.dataset.i].l)));
    $('pref-gestisci').addEventListener('click', () => ctx.gestisci());
    if (promemoria) $('pref-gestisci').title = 'È da un po\' che non salvi una copia dei preferiti';
  }

  // ------------------------------------------------ gestione
  function daRicordare() {
    const n = leggi().length;
    const ultima = +(localStorage.getItem(CHIAVE_EXPORT) || 0);
    return n >= 3 && Date.now() - ultima > 30 * 86400000;
  }

  function gestisci(c) {
    const p = $('pannello');
    p.className = 'scheda aperta';
    const lista = leggi();
    let h = '<div class="scheda-testa"><button type="button" class="maniglia" id="maniglia" aria-label="Apri o chiudi"></button>' +
      '<button type="button" class="link" id="torna">‹ Torna alla mappa</button><h2>I tuoi preferiti</h2></div>';
    // ogni preferito: nome (si può cambiare), dove sta, meteo di oggi e domani (gli stessi valori della fila in alto),
    // apri sulla mappa, metti o togli dal confronto, sposta, togli
    const nelConfronto = l => !!(MR.confronto && MR.confronto.contiene(l));
    h += lista.length ? '<ul class="gestione">' + lista.map((x, i) => {
      const l = luogo(x), d = dati.get(x.id), conf = nelConfronto(l);
      return '<li>' +
        '<input type="text" value="' + esc(x.nome) + '" data-nome="' + i + '" aria-label="Nome di ' + esc(x.l.n) + '">' +
        '<span class="comandi"><button type="button" data-su="' + i + '" aria-label="Sposta su" title="Sposta su"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button type="button" data-giu="' + i + '" aria-label="Sposta giù" title="Sposta giù"' + (i === lista.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button type="button" data-via="' + i + '" aria-label="Togli dai preferiti" title="Togli dai preferiti">✕</button></span>' +
        '<span class="nota">' + esc(x.l.n) + (x.l.r ? ' · ' + esc(x.l.r) : '') + (typeof x.l.q === 'number' ? ' · ' + Math.round(x.l.q) + ' m s.l.m.' : '') + '</span>' +
        '<div class="pref-meteo">' + (d && d.media ? giornoBreve(d, 0, 'oggi') + giornoBreve(d, 1, 'domani') + '<span class="nota">°C · massima e minima</span>'
          : '<span class="nota"><span class="attesa piccola"></span> meteo in arrivo…</span>') + '</div>' +
        '<div class="pref-azioni"><button type="button" class="bottone-piccolo" data-apri-pref="' + i + '">Apri sulla mappa</button>' +
        '<button type="button" class="bottone-piccolo" data-conf-pref="' + i + '" aria-pressed="' + conf + '">' + (conf ? '✓ Nel confronto' : '⇄ Aggiungi al confronto') + '</button></div>' +
        '</li>';
    }).join('') + '</ul>'
      : '<div class="stato-vuoto"><b>Ancora nessun preferito</b>Apri la scheda di un luogo e premi ☆ Preferiti, oppure tieni premuto sulla mappa (tasto destro sul PC) e scegli «Aggiungi ai preferiti».</div>';
    h += '<h3>Portarli sul telefono o salvarli</h3>' +
      '<p class="nota">I preferiti stanno solo in questo browser: se cancelli i dati di navigazione spariscono.</p>' +
      (daRicordare() ? '<p class="avviso-quota forte">È da più di un mese che non salvi una copia: conviene esportarli.</p>' : '') +
      '<div class="riga-bottoni"><button type="button" class="bottone-piccolo" id="pref-link">Copia link con i miei preferiti</button>' +
      '<button type="button" class="bottone-piccolo" id="pref-esporta">Esporta su file</button>' +
      '<label class="bottone-piccolo file">Importa da file<input type="file" id="pref-importa" accept=".json,application/json" hidden></label></div>' +
      '<p class="nota" id="pref-messaggio"></p>' +
      '<p class="nota">Apri il link sul telefono (o su un altro computer): la pagina ti chiede se aggiungere i preferiti a quelli che hai già.</p>';
    p.innerHTML = h;
    $('torna').addEventListener('click', c.chiudi);
    $('maniglia').addEventListener('click', () => p.classList.toggle('aperta'));
    const rifai = () => gestisci(c);
    p.querySelectorAll('[data-nome]').forEach(inp => inp.addEventListener('change', () => {
      const a = leggi(); const v = inp.value.trim(); a[+inp.dataset.nome].nome = v || a[+inp.dataset.nome].l.n; salva(a);
    }));
    const sposta = (i, d) => { const a = leggi(); [a[i], a[i + d]] = [a[i + d], a[i]]; salva(a); rifai(); };
    p.querySelectorAll('[data-su]').forEach(b => b.addEventListener('click', () => sposta(+b.dataset.su, -1)));
    p.querySelectorAll('[data-giu]').forEach(b => b.addEventListener('click', () => sposta(+b.dataset.giu, 1)));
    p.querySelectorAll('[data-via]').forEach(b => b.addEventListener('click', () => { const a = leggi(); a.splice(+b.dataset.via, 1); salva(a); rifai(); }));
    p.querySelectorAll('[data-apri-pref]').forEach(b => b.addEventListener('click', () => ctx.apri(luogo(lista[+b.dataset.apriPref]))));
    p.querySelectorAll('[data-conf-pref]').forEach(b => b.addEventListener('click', () => {
      if (!MR.confronto) return;
      const su = p.scrollTop;
      MR.confronto.cambia(luogo(lista[+b.dataset.confPref]));
      rifai();
      p.scrollTop = su;
    }));
    $('pref-link').addEventListener('click', copiaLink);
    $('pref-esporta').addEventListener('click', esporta);
    $('pref-importa').addEventListener('change', e => importaFile(e.target.files[0], rifai));
  }
  function messaggio(t) { const m = $('pref-messaggio'); if (m) m.textContent = t; }

  // ------------------------------------------------ link, esporta, importa
  const inBase64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const daBase64 = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
  function linkPreferiti() {
    const dati_ = leggi().map(p => [p.nome].concat(CAMPI.map(k => p.l[k] ?? null)));
    return location.origin + location.pathname + '#preferiti=' + inBase64(JSON.stringify(dati_));
  }
  async function copiaLink() {
    const link = linkPreferiti();
    try { await navigator.clipboard.writeText(link); messaggio('Link copiato: incollalo dove vuoi (es. in un messaggio a te stesso) e aprilo sul telefono.'); }
    catch (e) { window.prompt('Copia questo link:', link); }
  }
  function esporta() {
    const blob = new Blob([JSON.stringify({ tipo: 'meteo-radar-preferiti', versione: 1, preferiti: leggi() }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'meteo-radar-preferiti.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    localStorage.setItem(CHIAVE_EXPORT, String(Date.now()));
    messaggio('File salvato nella cartella dei download.');
    disegnaBarra();
  }
  // unisce senza doppioni; restituisce quanti ne ha aggiunti
  function unisci(nuovi) {
    const a = leggi();
    let n = 0;
    for (const x of nuovi) {
      const l = x && pulito(x.l);
      if (!l) continue;
      const id = typeof x.id === 'string' && x.id.length < 200 && /^L:/.test(x.id) ? x.id : 'P:' + l.la.toFixed(4) + ',' + l.lo.toFixed(4);
      if (a.some(p => p.id === id)) continue;
      a.push({ id, nome: String(x.nome || l.n).slice(0, 60), l }); n++;
    }
    salva(a);
    return n;
  }
  function importaFile(f, dopo) {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(r.result);
        if (j.tipo !== 'meteo-radar-preferiti' || !Array.isArray(j.preferiti)) throw new Error('non è un file di preferiti');
        const n = unisci(j.preferiti);
        dopo(); messaggio(n + ' preferiti aggiunti.');
      } catch (e) { messaggio('File non valido: ' + e.message); }
    };
    r.readAsText(f);
  }
  // all'avvio: se l'indirizzo contiene dei preferiti, chiede se aggiungerli
  function daLink() {
    const m = location.hash.match(/preferiti=([A-Za-z0-9_-]+)/);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const righe = JSON.parse(daBase64(m[1]));
      const nuovi = righe.map(r => {
        const l = {}; CAMPI.forEach((k, i) => { if (r[i + 1] !== null && r[i + 1] !== undefined) l[k] = r[i + 1]; });
        const id = inElenco(x => x.n === l.n && x.r === l.r && Math.abs(x.la - l.la) < 1e-3) ? 'L:' + l.n + '|' + l.r : null;
        return { id, nome: r[0], l };
      });
      if (!nuovi.length) return;
      if (window.confirm('Il link contiene ' + nuovi.length + ' preferiti. Li aggiungo ai tuoi?')) unisci(nuovi);
    } catch (e) { /* link rovinato: si ignora */ }
  }

  // ------------------------------------------------ punto scelto sulla mappa (tocco lungo o tasto destro)
  function regioneDi(la, lo, paese) {
    const reg = MR.regioni && MR.regioni[paese || 'IT'];
    if (!reg) return null;
    const dentro = (x, y, an) => { let c = false; for (let i = 0, j = an.length - 1; i < an.length; j = i++) { const [xi, yi] = an[i], [xj, yj] = an[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    for (const f of reg.features) {
      const g = f.geometry, pol = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      if (pol.some(p => dentro(lo, la, p[0]) && !p.slice(1).some(b => dentro(lo, la, b)))) return f.properties.nome;
    }
    return null;
  }
  function puntoScelto(mappa, latlng, paese) {
    const la = +latlng.lat.toFixed(4), lo = +latlng.lng.toFixed(4);
    const r = regioneDi(la, lo, paese);
    const div = document.createElement('div');
    div.className = 'punto-scelto';
    div.innerHTML = '<b>Punto scelto</b><div class="nota">' + la.toLocaleString('it-IT') + ', ' + lo.toLocaleString('it-IT') + (r ? ' · ' + esc(r) : '') + '</div>' +
      '<label>Nome <input type="text" value="Punto scelto" maxlength="60"></label>' +
      '<label class="spunta"><input type="checkbox"> è una cima, una cresta o un passo (posto esposto)</label>' +
      '<div class="riga-bottoni"><button type="button" class="bottone-piccolo" data-a="apri">Apri la scheda</button>' +
      '<button type="button" class="bottone-piccolo" data-a="salva">☆ Aggiungi ai preferiti</button></div>';
    const popup = L.popup({ minWidth: 240 }).setLatLng(latlng).setContent(div).openOn(mappa);
    const crea = () => {
      const l = { n: div.querySelector('input[type=text]').value.trim() || 'Punto scelto', la, lo, r: r || '', p: '', t: 'X', s: 'punto scelto' };
      if (paese) l.paese = paese;
      if (div.querySelector('input[type=checkbox]').checked) l.e = 1;
      const id = 'P:' + la.toFixed(4) + ',' + lo.toFixed(4);
      if (!oggetti.has(id)) oggetti.set(id, l);
      return oggetti.get(id);
    };
    div.querySelector('[data-a=apri]').addEventListener('click', () => { mappa.closePopup(popup); ctx.apri(crea()); });
    div.querySelector('[data-a=salva]').addEventListener('click', () => {
      const l = crea();
      if (!contiene(l)) cambia(l);
      mappa.closePopup(popup);
      ctx.apri(l);
    });
  }

  // ------------------------------------------------ avvio
  function avvia(c) {
    ctx = c;
    daLink();
    document.addEventListener('mr-preferiti', () => aggiornaBarra());
    aggiornaBarra();
    setInterval(() => aggiornaBarra(), 10 * 60 * 1000); // ogni giro aggiorna solo ciò che ha più di un'ora
  }

  return { avvia, contiene, cambia, tutti, extraInRegione, ricollega, aggiornaCopia, gestisci, puntoScelto, regioneDi, linkPreferiti, idDi, daLink };
})();
