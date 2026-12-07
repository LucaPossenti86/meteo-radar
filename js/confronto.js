// Confronto tra località: da 2 a 4 posti affiancati, giorno per giorno.
// L'elenco resta salvato nel browser (localStorage 'mr_confronto').
window.MR = window.MR || {};

MR.confronto = (function () {
  const CHIAVE = 'mr_confronto', MAX = 4;
  const SETT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const gradi = v => ok(v) ? Math.round(v) + '°' : '–';
  const id = l => l.n + '|' + l.r + (l.t === 'G' || l.t === 'X' ? '|' + l.la + ',' + l.lo : '');
  const CAMPI = ['n', 'la', 'lo', 'q', 'e', 'r', 'p', 't', 's', 'paese'];
  const copie = new Map(); // id -> luogo ricostruito (sempre lo stesso oggetto)
  let giri = 0;            // ogni apertura del confronto ha il suo numero: vale solo l'ultima

  // ogni voce: {id, l: copia del luogo}; le vecchie voci (solo il testo "nome|regione") erano in Italia
  function leggi() {
    let a;
    try { a = JSON.parse(localStorage.getItem(CHIAVE) || '[]'); } catch (e) { a = []; }
    return a.map(x => typeof x === 'string' ? { id: x, l: null } : x);
  }
  function salva(a) { try { localStorage.setItem(CHIAVE, JSON.stringify(a)); } catch (e) { /* pieno */ } document.dispatchEvent(new CustomEvent('mr-confronto')); }
  function contiene(l) { return leggi().some(x => x.id === id(l)); }
  function cambia(l) {
    let a = leggi();
    if (a.some(x => x.id === id(l))) a = a.filter(x => x.id !== id(l));
    else {
      if (a.length >= MAX) {
        const uscito = a.shift(); // il più vecchio esce, e lo si dice
        const nome = uscito && (uscito.l ? uscito.l.n : String(uscito.id).split('|')[0]);
        document.dispatchEvent(new CustomEvent('mr-stato', { detail: 'Il confronto tiene al massimo ' + MAX + ' posti: ho tolto ' + nome + '.' }));
      }
      const c = {}; CAMPI.forEach(k => { if (l[k] !== undefined && l[k] !== null && l[k] !== '') c[k] = l[k]; });
      a.push({ id: id(l), l: c });
    }
    salva(a);
  }
  function trova(x) {
    for (const lista of Object.values(MR.luoghi || {})) { const l = lista.find(y => id(y) === x.id); if (l) return l; }
    if (!x.l) return null;
    if (!copie.has(x.id)) copie.set(x.id, Object.assign({}, x.l));
    return copie.get(x.id);
  }
  function luoghi() { return leggi().map(trova).filter(Boolean); }
  // toglie tutti i posti dal confronto
  function svuota() { salva([]); }
  // i paesi dei posti in confronto (per caricare i loro elenchi all'avvio)
  function paesi() { return [...new Set(leggi().map(x => x.l && x.l.paese).filter(Boolean))]; }

  // ctx: { paese, apriLuogo(l), chiudi() }
  async function mostra(ctx) {
    const p = $('pannello');
    p.className = 'scheda aperta';
    const elenco = luoghi();
    let h = '<div class="scheda-testa"><button type="button" class="maniglia" id="maniglia" aria-label="Apri o chiudi"></button>' +
      '<button type="button" class="link" id="torna">‹ Torna alla mappa</button><h2>Confronto tra località</h2></div>';
    if (elenco.length < 2) {
      p.innerHTML = h + '<div class="stato-vuoto"><b>Servono almeno 2 posti</b>Apri la scheda di un luogo e premi <b>+ Confronta</b> (massimo ' + MAX + '), oppure usa «⇄ Aggiungi al confronto» tra i preferiti.</div>' +
        (elenco.length ? '<p class="nota">Per ora c\'è: ' + esc(elenco[0].n) + '.</p><div class="riga-bottoni"><button type="button" class="bottone-piccolo" id="confronto-svuota">Svuota il confronto</button></div>' : '');
      collega(ctx);
      return;
    }
    p.innerHTML = h + '<p class="nota" id="confronto-attesa"><span class="attesa piccola"></span> Prendo il meteo dei posti…</p>';
    collega(ctx);
    const giro = ++giri;
    const errori = [];
    const ris = await MR.meteo.perPunti(elenco, msg => errori.push(msg));
    // nel frattempo hai aperto altro: il confronto non si sovrappone
    if (giro !== giri || !$('confronto-attesa')) return;
    const colonne = elenco.map(l => ({ l, m: ris.get(l) }));
    h += errori.map(e => '<p class="avviso-errore">' + esc(e) + '</p>').join('');
    const giorni = (colonne.find(c => c.m) || {}).m ? colonne.find(c => c.m).m.r.giorni.filter(g => g.rel >= 0 && g.rel <= 7) : [];
    h += '<div class="confronto-comandi"><span class="nota">' + colonne.length + ' posti su ' + MAX + '</span><span class="spazio"></span>' +
      '<button type="button" class="bottone-piccolo" id="confronto-svuota">Svuota il confronto</button></div>' +
      '<p class="nota">Per ogni giorno: massima / minima in °C, probabilità di almeno 1 mm di pioggia nel giorno (%) e voto bel tempo (8–20, da 1 a 10). In evidenza arancione il posto col voto migliore di ogni giorno.</p>' +
      '<div class="tabella-scorre"><table class="confronto"><thead><tr><th></th>' +
      colonne.map((c, i) => '<th><button type="button" class="link" data-apri="' + i + '">' + esc(c.l.n) + '</button>' +
        '<div class="nota">' + (typeof c.l.q === 'number' ? Math.round(c.l.q) + ' m s.l.m.' : esc(c.l.r || '')) + '</div>' +
        '<button type="button" class="togli" data-togli="' + i + '" aria-label="Togli ' + esc(c.l.n) + '">×</button></th>').join('') + '</tr></thead><tbody>';
    for (const g of giorni) {
      const celle = colonne.map(c => (c.m ? c.m.r.giorni.find(x => x.data === g.data) : null));
      const voti = celle.map(x => (x && x.giornata.voto) || 0);
      const migliore = Math.max(...voti);
      const d = new Date(g.data + 'T12:00:00');
      h += '<tr><th>' + (g.rel === 0 ? 'Oggi' : g.rel === 1 ? 'Domani' : g.rel === 2 ? 'Dopodomani' : SETT[d.getDay()] + ' ' + d.getDate()) + '</th>' +
        celle.map((x, i) => !x ? '<td>–</td>' : '<td class="' + (voti[i] === migliore && migliore > 0 && voti.filter(v => v === migliore).length < voti.length ? 'meglio' : '') + '">' +
          MR.simboli.svg(x.giornata.simbolo, false, 26) + '<div class="temp"><b>' + gradi(x.tmax) + '</b> / ' + gradi(x.tmin) + '<span class="nota">C</span></div>' +
          '<div class="riga-dato">pioggia <b>' + (ok(x.prob1mm ?? x.giornata.prob) ? Math.round(x.prob1mm ?? x.giornata.prob) + ' %' : '–') + '</b></div>' +
          '<div class="riga-dato voto-c">voto <b>' + x.giornata.voto + '/10</b></div></td>').join('') + '</tr>';
    }
    h += '</tbody></table></div><p class="nota">Media per famiglie di modelli. Per i posti di cui hai aperto la scheda è la media di tutti i modelli.</p>';
    p.innerHTML = h;
    collega(ctx);
    p.querySelectorAll('[data-apri]').forEach(b => b.addEventListener('click', () => ctx.apriLuogo(colonne[+b.dataset.apri].l)));
    p.querySelectorAll('[data-togli]').forEach(b => b.addEventListener('click', () => { cambia(colonne[+b.dataset.togli].l); mostra(ctx); }));
  }
  function collega(ctx) {
    $('torna').addEventListener('click', ctx.chiudi);
    $('maniglia').addEventListener('click', () => $('pannello').classList.toggle('aperta'));
    const sv = $('confronto-svuota');
    if (sv) sv.addEventListener('click', () => { if (window.confirm('Tolgo tutti i posti dal confronto?')) { svuota(); mostra(ctx); } });
  }

  return { contiene, cambia, luoghi, mostra, leggi, paesi, svuota };
})();
