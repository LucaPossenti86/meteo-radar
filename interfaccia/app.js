// Meteo-Radar · interfaccia (7/12/2026). Pianifica (home) e scheda, collegate al motore (window.MR).
// Disegna soltanto: tutti i calcoli stanno nel motore. Direzione visuale C, token --mr- in tokens.css.
// Regole: mai "vai / non andare"; i livelli di attenzione hanno sempre forma + parola + colore; fonti e ora sempre visibili.
(function () {
'use strict';
const $ = s => document.querySelector(s);
const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, s = 24, c = '') => `<svg class="${c}" width="${s}" height="${s}" aria-hidden="true"><use href="#${n}"/></svg>`;
const mig = x => ok(x) ? String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, '.').replace('-', '−') : '–';
const n0 = x => ok(x) ? String(Math.round(x)).replace('-', '−') : '–';
const n1 = x => ok(x) ? (Math.round(x * 10) / 10).toString().replace('.', ',').replace('-', '−') : '–';
const n2 = x => ok(x) ? (Math.round(x * 100) / 100).toFixed(2).replace('.', ',') : '–';
const hh = h => String(h).padStart(2, '0');
const ora = t => { const d = new Date(t); return hh(d.getHours()) + ':' + hh(d.getMinutes()); };
const LVTXT = { nota: '○ da notare', att: '△ attenzione', all: '■ allarme' };
const LVSYM = { nota: '○', att: '△', all: '■' };
const DAL_MOTORE = { nota: 'nota', attenzione: 'att', allarme: 'all' };
const badge = (l, t) => l ? `<span class="badge l-${l}">${t ? LVSYM[l] + ' ' + t : LVTXT[l]}</span>` : '';
// voto del bel tempo scritto "7/10" (richiesta di Luca 7/12: niente barra a quadratini)
const su10 = v => ok(v) ? `${v}<span class="u10">/10</span>` : '–';
// perché il voto non è 10 (7/12/2026 sera): "−2 vento · −1 freddo", dal motivo che pesa di più
const motiviVoto = (m, max) => !Array.isArray(m) ? '' : !m.length ? 'nessun punto tolto' :
  m.slice().sort((a, b) => b.punti - a.punti).slice(0, max || 9).map(x => `−${x.punti}\u00a0${MR.previsione.NOMI_VOTO[x.k] || x.k}`).join(' · ');
const LEGENDA_VOTO = 'Voto bel tempo da 1 a 10 (es. 7/10): toglie punti per nuvole, pioggia, nebbia, temporali, vento (da 10 km/h), raffiche e freddo percepito';
const ROSAL = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ovest', 'ovest', 'nord-ovest'], ROSA = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const dirS = d => ok(d) ? ROSA[Math.round(d / 45) % 8] : '', dirL = d => ok(d) ? ROSAL[Math.round(d / 45) % 8] : '';
// la freccia punta dove va il vento (da cui viene + 180°): l'icona disegnata punta in basso, cioè verso sud
const freccia = (d, s = 14) => ok(d) ? `<svg class="arrow" width="${s}" height="${s}" style="transform:rotate(${d}deg)" aria-hidden="true"><use href="#i-freccia"/></svg>` : '';
const GIORNI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'], GIORNI_L = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const dataDi = s => new Date(s + 'T12:00:00');
const giornoBreve = s => { const d = dataDi(s); return GIORNI[d.getDay()] + ' ' + d.getDate(); };
const giornoLungo = s => { const d = dataDi(s); return GIORNI_L[d.getDay()] + ' ' + d.getDate() + ' ' + MESI[d.getMonth()]; };
const maiusc = s => s ? s[0].toUpperCase() + s.slice(1) : s;

// simboli del motore → disegni (di notte luna al posto del sole)
function glifo(simbolo, notte) {
  switch (simbolo) {
    case 'sereno': return notte ? 'luna' : 'sole';
    case 'poco-nuvoloso': return notte ? 'velatonotte' : 'velato';
    case 'nuvoloso': case 'coperto': case 'nebbia': case 'rovesci': case 'pioggia': case 'neve': case 'temporale': return simbolo;
    default: return 'nd';
  }
}
const nomeModello = n => n.replace(/^(\w+?)_seamless$/, (m, f) => ({ icon: 'ICON', meteofrance: 'Météo-France', knmi: 'HARMONIE', gfs: 'GFS', ukmo: 'UKMO', gem: 'GEM' }[f] || f) + ' (unione)');
const nomeSimbolo = s => (MR.simboli.nomi[s] || 'nessun dato');
// role="img" + aria-label: il nome del simbolo lo legge anche il lettore di schermo, non solo il mouse (revisione 8/12/2026)
const gl = (simbolo, s = 24, notte = false) => { const n = esc(nomeSimbolo(simbolo)); return `<span role="img" aria-label="${n}" title="${n}">${ic('g-' + glifo(simbolo, notte), s)}</span>`; };

// soglie dei singoli valori orari (le stesse del motore per il giorno)
// vento medio 20/40/60, raffiche 50/70/90 km/h (8/12/2026, scelta di Luca)
const lvV = v => !ok(v) ? '' : v >= 60 ? 'all' : v >= 40 ? 'att' : v >= 20 ? 'nota' : '';
const lvR = v => !ok(v) ? '' : v >= 90 ? 'all' : v >= 70 ? 'att' : v >= 50 ? 'nota' : '';
const lvMax = (a, b) => { const o = ['', 'nota', 'att', 'all']; return o.indexOf(a) >= o.indexOf(b) ? a : b; };
const lvTS = v => !ok(v) ? '' : v >= 60 ? 'all' : v >= 40 ? 'att' : v >= 20 ? 'nota' : '';
const lvTA = v => !ok(v) ? '' : v < -25 ? 'all' : v < -15 ? 'att' : '';
const lvVIS = v => !ok(v) ? '' : v < 1000 ? 'att' : v < 5000 ? 'nota' : '';

// ------------------------------------------------ soglie personali della finestra di bel tempo (7/12/2026)
// Il motore legge MR.previsione.SOGLIE_FINESTRA ogni volta: qui si cambiano i valori (salvati nel browser) senza toccare il motore.
// Le finestre dei giorni sono calcolate quando si scarica la scheda: dopo una modifica si ricalcolano dai dati orari.
const SOGLIE_BASE = Object.assign({}, MR.previsione.SOGLIE_FINESTRA);
const CHIAVE_SOGLIE = 'mr-soglie-finestra';
const CAMPI_SOGLIE = [
  ['pioggia', 'Probabilità di pioggia', '%', 'sotto', 5, 80, 5, 1],
  ['temporali', 'Rischio temporali', '%', 'sotto', 5, 80, 5, 1],
  ['vento', 'Vento medio', 'km/h', 'sotto', 10, 100, 5, 1],
  ['visibilita', 'Visibilità', 'km', 'oltre', 1, 20, 1, 1000],
];
function applicaSoglie(x) {
  const so = MR.previsione.SOGLIE_FINESTRA;
  Object.assign(so, SOGLIE_BASE);
  if (x && typeof x === 'object') CAMPI_SOGLIE.forEach(([k, , , , min, max, , f]) => { const v = +x[k]; if (Number.isFinite(v) && v >= min * f && v <= max * f) so[k] = v; });
}
try { applicaSoglie(JSON.parse(localStorage.getItem(CHIAVE_SOGLIE) || 'null')); } catch (e) { applicaSoglie(null); }
const sogliePersonali = () => CAMPI_SOGLIE.some(([k]) => MR.previsione.SOGLIE_FINESTRA[k] !== SOGLIE_BASE[k]);
function ricalcolaFinestre(v) { MR.scheda.ricalcolaFinestre(v); } // solo tra alba e tramonto (motore, 7/12/2026 sera)
function dialogoSoglie(dopo) {
  const so = MR.previsione.SOGLIE_FINESTRA, prima = document.activeElement;
  const campo = ([k, nome, u, verso, min, max, passo, f]) => `<div class="sfld"><label for="so-${k}">${nome} <span class="cap">${verso} questo valore</span></label>
    <span class="sin"><input id="so-${k}" type="number" inputmode="numeric" min="${min}" max="${max}" step="${passo}" value="${so[k] / f}" required aria-describedby="so-${k}-h"><span>${u}</span></span>
    <span class="cap" id="so-${k}-h">da ${min} a ${max} · di partenza ${SOGLIE_BASE[k] / f}</span></div>`;
  const ov = document.createElement('div');
  ov.className = 'ovl';
  ov.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="sot"><form novalidate><h2 id="sot">Soglie della finestra di bel tempo</h2>
    <p>Un'ora è "buona" quando tutti i valori stanno dalla parte giusta della soglia. Valgono per tutte le schede, solo in questo browser.</p>
    ${CAMPI_SOGLIE.map(campo).join('')}<p class="cap" id="soErr" role="alert"></p>
    <div class="acts" style="justify-content:space-between;margin-top:14px"><button class="btn" type="button" data-so="base">Valori di partenza</button>
    <span style="display:flex;gap:8px"><button class="btn" type="button" data-so="annulla">Annulla</button><button class="btn pri" type="submit">Salva</button></span></div></form></div>`;
  document.body.appendChild(ov);
  const form = ov.querySelector('form');
  const chiudi = () => { ov.remove(); document.removeEventListener('keydown', tasti, true); if (prima && prima.focus) prima.focus(); };
  const tasti = e => {
    if (e.key === 'Escape') { e.preventDefault(); chiudi(); return; }
    if (e.key === 'Tab') { // il fuoco resta nel dialogo
      const f = [...form.querySelectorAll('input,button')], a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  };
  document.addEventListener('keydown', tasti, true);
  ov.addEventListener('click', e => { if (e.target === ov) chiudi(); });
  form.querySelector('[data-so=annulla]').onclick = chiudi;
  form.querySelector('[data-so=base]').onclick = () => CAMPI_SOGLIE.forEach(([k, , , , , , , f]) => { form.querySelector('#so-' + k).value = SOGLIE_BASE[k] / f; });
  form.onsubmit = e => {
    e.preventDefault();
    const nuove = {}, err = [];
    CAMPI_SOGLIE.forEach(([k, nome, , , min, max, , f]) => {
      const inp = form.querySelector('#so-' + k), v = parseFloat(String(inp.value).replace(',', '.'));
      const giusto = Number.isFinite(v) && v >= min && v <= max;
      inp.setAttribute('aria-invalid', String(!giusto));
      if (giusto) nuove[k] = v * f; else err.push(nome.toLowerCase() + ' (da ' + min + ' a ' + max + ')');
    });
    if (err.length) { form.querySelector('#soErr').textContent = 'Controlla: ' + err.join(', ') + '.'; form.querySelector('[aria-invalid=true]').focus(); return; }
    applicaSoglie(nuove);
    try { if (sogliePersonali()) localStorage.setItem(CHIAVE_SOGLIE, JSON.stringify(nuove)); else localStorage.removeItem(CHIAVE_SOGLIE); } catch (x) { /* niente */ }
    chiudi();
    if (dopo) dopo();
    annuncia(sogliePersonali() ? 'Soglie personali salvate' : 'Soglie di partenza ripristinate');
  };
  form.querySelector('input').focus();
}

const ICONA_TIPO = { K: 'i-cima', S: 'i-passo', M: 'i-cima' };
const iconaLuogo = (l, tipo) => {
  const t = (tipo || '').toLowerCase();
  if (/rifugio|bivacco/.test(t) || l.s === 'rifugio') return 'i-rifugio';
  if (/passo|sella/.test(t)) return 'i-passo';
  if (/cima|cresta|ghiacciaio/.test(t)) return 'i-cima';
  return ICONA_TIPO[l.t] || 'i-paese';
};
const contour = () => `<svg class="contour" viewBox="0 0 560 200" preserveAspectRatio="xMaxYMin slice" aria-hidden="true"><use href="#contour-g"/></svg>`;
const annuncia = t => { const el = $('#live'); if (el) el.textContent = t; };

// ------------------------------------------------ luogo nell'indirizzo (#scheda/…)
const CAMPI = ['n', 'la', 'lo', 'q', 'e', 'r', 'p', 't', 's', 'paese', 'k']; // k: tipo trovato dalla ricerca (cima, rifugio…), solo interfaccia
const compatto = l => { const o = {}; CAMPI.forEach(k => { if (l[k] !== undefined && l[k] !== null && l[k] !== '') o[k] = l[k]; }); return o; };
const inB64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const daB64 = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
const linkScheda = l => '#scheda/' + inB64(JSON.stringify(compatto(l)));
function luogoDaCodice(c) {
  try {
    const x = JSON.parse(daB64(c));
    if (typeof x.la !== 'number' || typeof x.lo !== 'number' || !x.n) return null;
    // se è un luogo degli elenchi, si usa proprio quello (stesso oggetto per la memoria del motore)
    for (const lista of Object.values(MR.luoghi || {})) {
      const l = lista.find(y => y.n === x.n && y.r === x.r && Math.abs(y.la - x.la) < 1e-4 && Math.abs(y.lo - x.lo) < 1e-4);
      if (l) return l;
    }
    return x;
  } catch (e) { return null; }
}

// ------------------------------------------------ aperte di recente (solo interfaccia, in questo browser)
const CHIAVE_RECENTI = 'mr_ui_recenti';
const recenti = () => { try { return JSON.parse(localStorage.getItem(CHIAVE_RECENTI) || '[]'); } catch (e) { return []; } };
function ricorda(l, tipo) {
  const c = compatto(l), id = c.n + '|' + c.la + ',' + c.lo;
  const prima = recenti(), vecchio = prima.find(x => x.id === id);
  const a = prima.filter(x => x.id !== id);
  a.unshift({ id, l: c, tipo: tipo || (vecchio && vecchio.tipo) || c.k || '', ora: Date.now() });
  try { localStorage.setItem(CHIAVE_RECENTI, JSON.stringify(a.slice(0, 8))); } catch (e) { /* pieno */ }
}
const fa = t => { const m = Math.round((Date.now() - t) / 60000); if (m < 60) return m <= 1 ? 'adesso' : m + ' min fa'; const h = Math.round(m / 60); if (h < 24) return h + ' h fa'; const g = Math.round(h / 24); return g === 1 ? 'ieri' : g + ' giorni fa'; };

// ------------------------------------------------ navigazione e quota
const NAV = [['home', 'Pianifica', '<path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z"/>'], ['mappa', 'Mappa', '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/>'],
  ['radar', 'Radar', '<circle cx="12" cy="12" r="8.5"/><path d="M12 12l6-6M12 7.5a4.5 4.5 0 1 0 4.5 4.5"/>'],
  ['confronto', 'Confronto', '<path d="M4 5h6v14H4zM14 5h6v14h-6z"/>'], ['preferiti', 'Preferiti', '<path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.9l-5.4 2.9 1.1-6-4.5-4.2 6.1-.8z"/>']];
const PRONTE = new Set(['home', 'mappa', 'radar', 'confronto', 'preferiti']);
function disegnaNav(cur) {
  const h = NAV.map(([k, t, d]) => `<a href="#${k}" ${cur === k ? 'aria-current="page"' : ''} class="${PRONTE.has(k) ? '' : 'soon'}"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">${d}</g></svg>${t}</a>`).join('');
  $('#nav').innerHTML = h; $('#tab').innerHTML = h;
}
window.disegnaQuotaMR = () => disegnaQuota();
window.linkSchedaMR = l => linkScheda(l);
function disegnaQuota() {
  const el = $('#quota'); if (!el || !MR.meteo) return;
  const c = MR.meteo.contatore(), L = MR.meteo.LIMITI;
  // riquadro leggero (8/12/2026): una parola e una percentuale. Di solito conta il limite del giorno;
  // se quello dell'ora o del minuto è più vicino al blocco, mostra quello
  const parti = [['oggi', c.giorno / L.giorno], ["quest'ora", c.ora / L.ora], ['al minuto', c.minuto / L.minuto]];
  let f = parti[0][1];
  parti.slice(1).forEach(([, x]) => { if (x > .8 && x > f) f = x; });
  const pc = Math.min(100, Math.round(f * 100));
  el.title = `${mig(c.giorno)} richieste oggi su ${mig(L.giorno)} · quest'ora ${mig(c.ora)} su ${mig(L.ora)} · al minuto ${mig(c.minuto)} su ${mig(L.minuto)} (servizio gratuito Open-Meteo)`;
  el.innerHTML = `<div class="qt"><span>Dati meteo utilizzati</span><b class="num">${pc}%</b></div><div class="meter${pc >= 80 ? ' pieno' : ''}" role="img" aria-label="${pc}% del limite gratuito"><i style="width:${pc}%"></i></div>`;
}

// ------------------------------------------------ telefono (14/12/2026, mockup approvato da Luca)
// stessa soglia delle regole @container app (max-width:760px) del foglio di stile
const telefono = () => (document.querySelector('.stage') || document.body).offsetWidth <= 760;
const SVG_MANIGLIA = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const SVG_ALTRO = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="19" r="1.8" fill="currentColor"/></svg>';
const SVG_AVANTI = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ------------------------------------------------ PIANIFICA (home)
let cercaTimer = null, cercaUltima = '', cercaRis = [], cercaSel = -1;
function vHome() {
  const oggi = new Date();
  const pref = MR.preferiti.tutti();
  const rec = recenti();
  let h = `<div class="homehead">${contour()}<p class="cap" style="position:relative;margin:0 0 6px">${maiusc(GIORNI_L[oggi.getDay()])} ${oggi.getDate()} ${MESI[oggi.getMonth()]}</p><h1>Dove vale la pena andare nei prossimi giorni?</h1>
  <div class="search">${ic('i-cerca', 20)}<input id="q" type="search" placeholder="Cerca una cima, un rifugio, un passo${telefono() ? '' : ' o un paese'}" aria-label="Cerca un posto" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="drop" aria-autocomplete="list"><div class="drop" id="drop" role="listbox" aria-label="Risultati"></div></div></div>
  <div class="cols"><section><div class="sech"><h2>Le tue mete</h2><span class="stamp" id="prefStamp"></span></div>`;
  if (!pref.length) {
    h += `<div class="empty">${ic('i-stella', 36)}<h2>Nessuna meta salvata</h2><p>Apri la scheda di un posto e premi <b>Aggiungi ai preferiti</b>: qui vedrai il voto e il vento dei prossimi quattro giorni per tutte le tue mete.</p></div>`;
  } else {
    const head = [0, 1, 2, 3].map(r => r === 0 ? 'Oggi' : r === 1 ? 'Domani' : '');
    if (telefono()) { // telefono: un riquadro per meta con 4 giorni; un tocco apre la scheda
      h += `<ul class="mcards">${pref.map((p, i) => `<li><a class="mcard" href="${linkScheda(p.luogo)}"><div class="mct">${ic(iconaLuogo(p.luogo), 22)}<div class="mcn"><div class="nm">${esc(p.nome)}</div><div class="cap">${[ok(p.luogo.q) ? `<span class="num">${mig(p.luogo.q)} m</span>` : '', esc(p.luogo.r || '')].filter(Boolean).join(' · ')}</div></div>${SVG_AVANTI}</div>
      <div class="mcg">${[0, 1, 2, 3].map(r => `<div class="mcc"><span class="ml" data-rel="${r}">${head[r] || '…'}</span><div class="mcv load" id="pc${i}_${r}"><div class="skel" style="width:70%"></div></div></div>`).join('')}</div></a></li>`).join('')}</ul>`;
    } else
    h += `<div class="scroll" tabindex="0" role="region" aria-label="Tabella, scorre in orizzontale"><table class="mx"><thead><tr><th>Meta</th>${head.map((t, i) => `<th id="ph${i}">${t || '…'}</th>`).join('')}</tr></thead><tbody>
    ${pref.map((p, i) => `<tr data-href="${linkScheda(p.luogo)}" tabindex="0" aria-label="Apri la scheda di ${esc(p.nome)}"><td><div style="display:flex;gap:8px;align-items:flex-start">${ic(iconaLuogo(p.luogo), 20)}<div><div class="nm">${esc(p.nome)}</div><div class="cap">${[ok(p.luogo.q) ? `<span class="num" style="white-space:nowrap">${mig(p.luogo.q)} m</span>` : '', esc(p.luogo.r || '')].filter(Boolean).join(' · ')}</div></div></div></td>${[0, 1, 2, 3].map(r => `<td class="load" id="pc${i}_${r}"><div class="skel" style="width:70%"></div></td>`).join('')}</tr>`).join('')}
    </tbody></table></div>`; // legenda tolta il 13/12/2026 (mockup approvato da Luca)
  }
  h += `</section><aside><h2>Aperte di recente</h2>${rec.length ? rec.slice(0, 5).map(r => `<a class="rec" href="${linkScheda(r.tipo && !r.l.k && (r.l.t === 'G' || r.l.t === 'X' || !r.l.t) ? Object.assign({}, r.l, { k: r.tipo.split(' · ')[0] }) : r.l)}">${ic(iconaLuogo(r.l, r.tipo), 22)}<div><div class="nm" style="font-weight:600">${esc(r.l.n)}</div><div class="cap">${[ok(r.l.q) ? mig(r.l.q) + ' m' : '', esc(r.l.r || '')].filter(Boolean).join(' · ')}</div></div><span class="cap">${fa(r.ora)}</span></a>`).join('') : '<p class="cap">Le schede che apri compaiono qui.</p>'}
  </aside></div>
  <p class="cap" style="margin-top:28px">Fonti: dati meteo Open-Meteo.com (CC BY 4.0) · ricerca GeoNames e Open-Meteo · OpenStreetMap solo a richiesta.</p>`;
  $('#view').innerHTML = h;
  collegaRicerca();
  $('#view').querySelectorAll('tr[data-href]').forEach(tr => {
    tr.addEventListener('click', () => { location.hash = tr.dataset.href; });
    tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); location.hash = tr.dataset.href; } });
  });
  if (pref.length) caricaMete(pref);
}
async function caricaMete(pref) {
  const vista = vistaAttuale;
  let intestato = false, errori = 0;
  // uno alla volta: la quota al minuto resta tranquilla e le righe compaiono man mano
  for (let i = 0; i < pref.length; i++) {
    let m;
    try { m = await MR.preferiti.meteoDi(pref[i].luogo); } catch (e) { m = null; }
    if (vista !== vistaAttuale) return; // si è cambiata pagina
    disegnaQuota();
    const giorni = m && m.media ? m.media.filter(g => g.rel >= 0 && g.rel <= 3) : [];
    if (!giorni.length) { errori++; for (let r = 0; r < 4; r++) { const c = $('#pc' + i + '_' + r); if (c) { c.className = c.classList.contains('mcv') ? 'mcv' : ''; c.innerHTML = r === 0 ? '<span class="cap">dati non arrivati</span>' : ''; } } continue; }
    if (!intestato) { giorni.forEach(g => { if (g.rel < 2) return; const th = $('#ph' + g.rel); if (th) th.textContent = maiusc(giornoBreve(g.data)); document.querySelectorAll(`.ml[data-rel="${g.rel}"]`).forEach(x => { x.textContent = maiusc(giornoBreve(g.data)); }); }); intestato = true; }
    const migliore = giorni.reduce((b, g) => ((g.giornata.voto || 0) > (b.giornata.voto || 0) ? g : b), giorni[0]);
    const tutti = giorni.every(g => g.giornata.voto === migliore.giornata.voto);
    giorni.forEach(g => {
      const c = $('#pc' + i + '_' + g.rel); if (!c) return;
      const tel = c.classList.contains('mcv');
      c.className = (tel ? 'mcv' : '') + (!tutti && g === migliore ? ' bestd' : '');
      c.innerHTML = tel ? cellaMetaTel(g, m) : cellaMeta(g, m);
    });
  }
  const st = $('#prefStamp');
  if (st) st.innerHTML = `<i></i>media dei modelli, aggiornata alle ${ora(Date.now())}${errori ? ` · ${errori} ${errori === 1 ? 'meta senza dati' : 'mete senza dati'}` : ''}`;
}
// telefono: solo voto e temperature (come nel mockup); il perché del voto resta nel suggerimento
function cellaMetaTel(g, m) {
  const corr = m && m.corretti && m.corretti[g.data];
  return `<b class="num" title="${esc(motiviVoto(g.giornata.motivi))}">${su10(g.giornata.voto)}</b><small class="num">${n0(corr && ok(corr.tmax) ? corr.tmax : g.tmax)}°/${n0(corr && ok(corr.tmin) ? corr.tmin : g.tmin)}°</small>`;
}
function cellaMeta(g, m) {
  const voto = g.giornata.voto;
  // temporali: la fascia (mattina o pomeriggio) con più famiglie di modelli che li vedono
  const ts = Math.max(0, ...g.fasce.filter(f => !f.notte).map(f => ok(f.temporale) ? f.temporale * 100 : 0));
  const lts = lvTS(ts);
  const v = g.vento;
  const corr = m && m.corretti && m.corretti[g.data];
  return `<div class="dc"><span class="vt num" title="${esc(motiviVoto(g.giornata.motivi))}">${su10(voto)}</span>
  <span class="w">${gl(g.simbolo || g.giornata.simbolo, 16)} ${n0(corr && ok(corr.tmax) ? corr.tmax : g.tmax)}° / ${n0(corr && ok(corr.tmin) ? corr.tmin : g.tmin)}°</span>
  ${v && ok(v.vMax) ? `<span class="w" style="grid-column:1/-1">${freccia(v.dir, 12)}${lvV(v.vMax) ? `<span class="lv l-${lvV(v.vMax)}">${LVSYM[lvV(v.vMax)] === '○' ? '' : LVSYM[lvV(v.vMax)]}${n0(v.vMax)}</span>` : n0(v.vMax)} km/h ${dirS(v.dir)}</span>` : '<span class="w" style="grid-column:1/-1">vento non arrivato</span>'}
  ${lts ? `<span class="badge l-${lts}" style="grid-column:1/-1">${LVSYM[lts]} temporali ${lts === 'all' ? 'molto probabili' : lts === 'att' ? 'probabili' : 'possibili'}</span>` : '<span class="cap" style="grid-column:1/-1">temporali poco probabili</span>'}</div>`;
}

// ricerca mentre si scrive (combobox accessibile)
function collegaRicerca() {
  const q = $('#q'), drop = $('#drop');
  if (!q) return;
  const chiudi = () => { drop.classList.remove('on'); q.setAttribute('aria-expanded', 'false'); cercaSel = -1; };
  const apri = () => { drop.classList.add('on'); q.setAttribute('aria-expanded', 'true'); };
  const disegna = (lista, testo, attesa) => {
    cercaRis = lista; cercaSel = -1;
    if (!testo) { chiudi(); return; }
    let h = lista.map((x, i) => `<button role="option" id="opt${i}" data-i="${i}" aria-selected="false">${ic(iconaLuogo(x.l, x.tipo), 22)}<span><span style="font-weight:600">${esc(x.l.n)}</span><br><span class="cap">${[ok(x.l.q) ? mig(x.l.q) + ' m' : '', esc(x.dove || x.l.r || '')].filter(Boolean).join(' · ')}</span></span><span class="tp">${esc(x.tipo || '')}</span></button>`).join('');
    if (attesa) h += `<div class="msg">Cerco anche all'estero…</div>`;
    else if (!lista.length) h += `<div class="msg">Nessun posto trovato con “${esc(testo)}”.</div>`;
    if (!attesa && testo.trim().length >= 3) h += `<button class="osm" data-osm="1">Non c'è? Cerca anche su OpenStreetMap (rifugi, bivacchi, cime minori)</button>`;
    drop.innerHTML = h; apri();
  };
  const scegli = i => { const x = cercaRis[i]; if (!x) return; ricorda(x.l, x.tipo); chiudi(); location.hash = linkScheda(x.l.t === 'G' || x.l.t === 'X' || !x.l.t ? Object.assign({}, x.l, { k: (x.tipo || '').split(' · ')[0] }) : x.l); };
  q.addEventListener('input', () => {
    const t = q.value; cercaUltima = t;
    clearTimeout(cercaTimer);
    if (t.trim().length < 2) { chiudi(); return; }
    cercaTimer = setTimeout(async () => {
      // prima i risultati locali (subito), poi quelli completi
      try { await MR.ricerca.caricaIndice(); } catch (e) { /* senza indice */ }
      if (cercaUltima !== t) return;
      disegna(MR.ricerca.cercaLocale(t), t, t.trim().length >= 3);
      const lista = await MR.ricerca.cerca(t);
      if (cercaUltima === t) disegna(lista, t, false);
    }, 220);
  });
  q.addEventListener('keydown', e => {
    const n = drop.querySelectorAll('[role=option]').length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!n) return; e.preventDefault();
      cercaSel = (cercaSel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      drop.querySelectorAll('[role=option]').forEach((b, i) => b.setAttribute('aria-selected', i === cercaSel));
      q.setAttribute('aria-activedescendant', 'opt' + cercaSel);
      drop.querySelector('#opt' + cercaSel).scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); scegli(cercaSel >= 0 ? cercaSel : 0); }
    else if (e.key === 'Escape') chiudi();
  });
  drop.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.osm) {
      b.textContent = 'Cerco su OpenStreetMap…'; b.disabled = true;
      try { const lista = await MR.ricerca.aggiungiOsm(q.value, cercaRis); disegna(lista, q.value, false); drop.querySelector('[data-osm]')?.remove(); }
      catch (err) { b.textContent = 'OpenStreetMap non risponde: riprova tra poco'; b.disabled = false; }
      return;
    }
    scegli(+b.dataset.i);
  });
  document.addEventListener('click', e => { if (!e.target.closest('.search')) chiudi(); });
}

// ------------------------------------------------ SCHEDA
const S = { l: null, v: null, rel: 0, errore: null, caricando: false, codice: '' };
async function vScheda(codice) {
  const l = luogoDaCodice(codice);
  if (!l) { $('#view').innerHTML = `<div class="err"><h2>Posto non riconosciuto</h2><p>L'indirizzo della scheda non è valido. <a href="#home">Torna a Pianifica</a> e cerca il posto.</p></div>`; return; }
  if (S.codice !== codice) { S.l = l; S.v = null; S.rel = 0; S.errore = null; S.codice = codice; }
  if (S.v) { disegnaScheda(); return; }
  S.caricando = true; S.errore = null; disegnaScheda();
  const vista = vistaAttuale;
  try {
    const v = await MR.scheda.scarica(l);
    if (vista !== vistaAttuale) return;
    S.v = v;
    ricalcolaFinestre(v);
    ricorda(l);
  } catch (e) {
    if (vista !== vistaAttuale) return;
    S.errore = e;
  }
  S.caricando = false; disegnaQuota(); disegnaScheda();
}
function intestazione(d) {
  const l = S.l, pref = MR.preferiti.contiene(l), conf = MR.confronto.contiene(l);
  const quota = d ? d.quota : l.q;
  const tipo = l.k || (d ? d.tipo : '');
  const vecchio = d && d.vecchio;
  let stamp = '';
  if (d) stamp = `<span class="stamp ${vecchio ? 'old' : ''}" style="margin-left:4px"><i></i>${vecchio ? 'dati delle ' + ora(d.scaricata) : 'aggiornata alle ' + ora(d.scaricata)}</span>`;
  else if (S.caricando) stamp = `<span class="stamp"><span class="spin" style="width:10px;height:10px"></span>scarico i dati…</span>`;
  const tel = telefono();
  const briciole = `<div class="crumb"><a href="#home">Pianifica</a>${l.r ? ' › ' + esc(l.r) : ''}</div>`;
  const barra = tel ? `<div class="tbar"><button class="indietro" id="bIndietro" aria-label="Torna indietro">${SVG_INDIETRO}</button>${briciole}${azioniTesta(pref, conf)}</div>` : briciole;
  return `<header class="head">${contour()}${barra}
  <div class="hrow"><div><h1>${esc(l.n)}</h1>
  <div class="meta">${ok(quota) ? `<span class="pill num">${mig(quota)} m</span>` : ''}${tipo ? `<span class="pill">${esc(tipo)}${l.e ? ' · posto esposto' : ''}</span>` : ''}${stamp}</div></div>
  ${d || tel ? '' : azioniTesta(pref, conf)}</div>
  ${d ? oggiTesta(d, tel ? '' : azioniTesta(pref, conf)) : ''}</header>`;
}
// pulsanti della testata (8/12/2026): stanno nella riga dei dati del giorno; la scritta resta "Aggiungi ai preferiti",
// la stella piena e il pulsante evidenziato dicono che il posto è già salvato
// Sul telefono (14/12/2026) sono due tondi con la sola icona, in alto a destra: il nome resta per i lettori di schermo.
function bottonePref(on) { const t = telefono(); return `<button class="btn ${on ? 'on' : ''}${t ? ' tondo' : ''}" id="bPref" aria-pressed="${on}"${t ? ' aria-label="Aggiungi ai preferiti" title="Aggiungi ai preferiti"' : ''}>${ic(on ? 'i-stellap' : 'i-stella', t ? 22 : 18)}${t ? '' : 'Aggiungi ai preferiti'}</button>`; }
function bottoneConf(on) { const t = telefono(); return `<button class="btn ${on ? 'on' : ''}${t ? ' tondo' : ''}" id="bConf" aria-pressed="${on}"${t ? ' aria-label="Nel confronto" title="Nel confronto"' : ''}>${ic('i-conf', t ? 22 : 18)}${t ? '' : on ? 'Nel confronto' : 'Confronta'}</button>`; }
function azioniTesta(pref, conf) { return `<div class="acts">${bottonePref(pref)}${bottoneConf(conf)}</div>`; }
const SVG_INDIETRO = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function oggiTesta(d, azioni) {
  const g = d.giorno, c = d.corretto;
  const aff = g.affidabilita ? maiusc(g.affidabilita) : '–';
  return `<div class="today"><div class="hero">${gl(g.simbolo || g.giornata.simbolo, 52)}<span class="t num">${n0(c && !c.uguale ? c.tmax : g.tmax)}°<small> / ${n0(c && !c.uguale ? c.tmin : g.tmin)}°</small></span></div>
  <div class="kv"><span class="cap">Voto bel tempo</span><b class="num">${su10(d.voto)}</b></div>
  <div class="kv"><span class="cap">Affidabilità</span><b class="affv">${tachimetro(g.scarto, aff)}${aff}</b></div>${azioni || ''}</div>`;
}
// Tachimetro dell'affidabilità (8/12/2026; soglie dalla pagella dal 9/12/2026): verde = alta (scarto sotto la soglia "alta"),
// giallo = media, rosso = bassa (oltre la soglia "bassa"). La lancetta segue lo scarto: 0° tutta a destra; ogni colore
// copre il suo tratto di scarto, così la lancetta sta sempre nel colore della scritta.
function tachimetro(scarto, nome) {
  if (!ok(scarto)) return '';
  const R = MR.previsione.REGOLE, a = R.sogliaAlta, b = R.sogliaBassa;
  const f = scarto < a ? 1 - 0.25 * scarto / a : scarto <= b ? 0.75 - 0.25 * (scarto - a) / (b - a) : 0.5 - 0.5 * Math.min(1, (scarto - b) / b);
  const cx = 22, cy = 21, r = 17, pos = Math.max(0, Math.min(1, f));
  const pt = (f, rr) => { const a = Math.PI * (1 - f); return `${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy - rr * Math.sin(a)).toFixed(1)}`; };
  const arco = (f1, f2, col) => `<path d="M${pt(f1, r)}A${r} ${r} 0 0 1 ${pt(f2, r)}" stroke="${col}" stroke-width="5" fill="none"/>`;
  return `<svg class="tach" width="44" height="26" viewBox="0 0 44 26" role="img" aria-label="Affidabilità ${esc(nome)}">${arco(0, .49, '#ef6b5b')}${arco(.51, .74, '#f2c14e')}${arco(.76, 1, '#4cc38a')}<path d="M${cx} ${cy}L${pt(pos, r - 3)}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="2.6" fill="currentColor"/></svg>`;
}
function striscia(d) {
  const np = d.giorni.filter(x => x.rel < 0).length;
  // tutte le tessere nella larghezza disponibile, senza barra di scorrimento (7/12/2026 sera, richiesta di Luca)
  return `<div class="daysw"><div class="days" id="days" role="group" aria-label="Scegli il giorno" style="--np:${np};--nf:${d.giorni.length - np}">${d.giorni.map(x => (x.rel === 0 ? '<span class="dsep" aria-hidden="true"></span>' : '') +
    `<button class="day ${x.rel < 0 ? 'past' : ''}" data-day="${x.rel}" aria-pressed="${x.rel === S.rel}"><span class="k${x.rel > 0 ? ' kf' : ''}">${x.rel < 0 ? 'passato' : x.rel === 0 ? 'oggi' : x.rel <= MR.scheda.ULTIMO_DETTAGLIATO ? 'ora per ora' : 'giornaliero'}</span><span class="dd">${giornoBreve(x.data)}</span>${gl(x.simbolo, 24)}${fasceMini(x.fasce)}<span class="tt num"><b>${n0(x.tmax)}°</b><span class="mn">${n0(x.tmin)}°</span></span><span class="sr">, massima ${n0(x.tmax)}°, minima ${n0(x.tmin)}°, voto ${ok(x.voto) ? x.voto + ' su 10' : 'non disponibile'}${x.motivi && x.motivi.length ? ': ' + motiviVoto(x.motivi) : ''}${x.fasce && x.fasce.length === 4 ? '. ' + NOMI_FASCE.map((f, i) => f + ' ' + nomeSimbolo(x.fasce[i])).join(', ') : ''}</span></button>`).join('')}</div></div>`;
}
// quattro mini-simboli sotto quello del giorno (8/12/2026, come la vista "6 ore" di 3B Meteo): notte, mattina, pomeriggio, sera
const NOMI_FASCE = ['notte', 'mattina', 'pomeriggio', 'sera'];
function fasceMini(f) {
  if (!f || f.length !== 4) return '';
  return `<span class="fz" aria-hidden="true">${f.map((s, i) => `<span title="${NOMI_FASCE[i]}: ${esc(nomeSimbolo(s))}">${ic('g-' + glifo(s, i === 0 || i === 3), 13)}</span>`).join('')}</span>`;
}
const FONTI = d => `Fonti: dati meteo <a href="https://open-meteo.com">Open-Meteo.com</a> (CC BY 4.0), media per famiglie di ${d ? d.modelli.quanti + ' modelli' : 'modelli'}${d && d.pagella && d.pagella.riferimento && d.pagella.riferimento.tipo === 'stazione' ? ' · correzione con ' + esc(d.pagella.riferimento.nome || 'stazione vicina') : ''}${d && d.montagna ? ' · valanghe <a href="https://avalanches.org">EAWS</a>' : ''} · ricerca GeoNames.`;

function disegnaScheda() {
  let h = '';
  if (S.errore) {
    const quota = S.errore instanceof MR.meteo.ErroreQuota;
    h = intestazione(null) + `<div class="err" role="alert"><h2>${quota ? 'Quota gratuita quasi finita' : 'Dati non arrivati'}</h2><p>${esc(S.errore.message || S.errore)}</p><p>${quota ? 'Il motore si ferma prima dei limiti di Open-Meteo per non farti bloccare.' : 'Controlla la connessione: se la scheda era già stata aperta, si vedono gli ultimi dati salvati.'}</p><button class="btn pri" id="bRiprova">Riprova</button></div>`;
    $('#view').innerHTML = h; collegaScheda(); return;
  }
  if (!S.v) {
    h = intestazione(null) + `<section class="sec" style="margin-top:22px"><div class="loadline"><span class="spin"></span>Scarico 19 modelli, scenari e storico… circa 55 chiamate della quota gratuita.</div><div class="syn" style="margin-top:16px">${'<div class="f"><div class="skel" style="width:45%"></div><div class="skel" style="height:26px;width:65%"></div><div class="skel"></div></div>'.repeat(6)}</div><div class="skel" style="height:260px;margin-top:24px"></div></section>`;
    $('#view').innerHTML = h; collegaScheda(); return;
  }
  const d = MR.scheda.giorno(S.l, S.v, S.rel);
  S.rel = d.giorno.rel;
  h = intestazione(d) + striscia(d);
  if (d.vecchio) h = `<div class="banner l-nota" role="status">${ic('i-info', 20)}<div><b>Senza rete.</b> Stai vedendo i dati salvati alle ${ora(d.scaricata)}${d.motivo ? '' : ''}. Riapri la scheda quando torna la connessione.</div></div>` + h;
  if (d.errori.length) h += `<div class="banner l-nota" role="status" style="margin-top:14px">${ic('i-info', 20)}<div><b>Alcuni dati non sono arrivati</b> (${esc(d.errori.map(x => x.split(':')[0]).join(', '))}). La scheda si riscarica da sola tra 2 minuti: riaprila più tardi.</div></div>`;
  const g = d.giorno;
  if (g.rel < 0) h += passato(d);
  else if (g.rel > MR.scheda.ULTIMO_DETTAGLIATO) h += giornaliero(d);
  else h += dettagliato(d);
  h += `<section class="sec"><h2>Dettaglio per esperti</h2>${esperto(d)}<p class="cap" style="margin-top:18px">${FONTI(d)}</p></section>`;
  $('#view').innerHTML = h;
  collegaScheda(d);
}
const riga = (d, k) => d.gita.find(x => x.k === k);
// riquadri della sintesi come cruscotto (8/12/2026): simbolo colorato secondo il livello, valore grande, una riga breve.
// I dettagli tecnici (soglie, fonti) restano nel suggerimento che compare passando sopra il riquadro.
const ICO_SINTESI = {
  finestra: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  temporali: '<path d="M13 2.5L5 13.5h6l-1.5 8 8.5-11.5h-6z"/>',
  vento: '<path d="M3 8.5h11a3 3 0 1 0-3-3M3 12.5h15a3 3 0 1 1-3 3M3 16.5h7"/>',
  zero: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.2 4l2.8 2 2.8-2M9.2 20l2.8-2 2.8 2"/>',
  temperatura: '<path d="M10 14.2V5a2 2 0 1 1 4 0v9.2a4 4 0 1 1-4 0z"/><path d="M12 9v7.5"/>',
  pioggia: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
  valanghe: '<path d="M2.5 20l7-12 4 6 2.5-3.5L21.5 20z"/><path d="M7.6 11.2l1.9 1.1 1.8-1.1"/>',
  affidabilita: '<circle cx="12" cy="12" r="8.5"/><path d="M8.2 12.2l2.6 2.6 5-5.6"/>',
};
function icoSintesi(n) {
  const k = /^Finestra/.test(n) ? 'finestra' : /^Temporali/.test(n) ? 'temporali' : /^Vento/.test(n) ? 'vento' : /^Zero/.test(n) ? 'zero'
    : /^Temperatura/.test(n) ? 'temperatura' : /^Pioggia/.test(n) ? 'pioggia' : /^Valanghe/.test(n) ? 'valanghe' : 'affidabilita';
  return `<span class="fi" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICO_SINTESI[k]}</g></svg></span>`;
}
// scenari dell'ensemble: "132 scenari di ECMWF, ICON, GFS" (dal 9/12/2026 più modelli)
const testoScenari = m => m.ensemble + ' scenari di ' + ((m.ensembleNomi && m.ensembleNomi.length) ? m.ensembleNomi.join(', ') : 'ECMWF');
function fat(n, v, s, th, l, extra) {
  const tip = th ? String(th).replace(/<[^>]+>/g, '') : '';
  return `<div class="f${l ? ' lv-' + l : ''}"${tip ? ` title="${esc(tip)}"` : ''}>${icoSintesi(n)}<div class="fb"><div class="n"><span>${n}</span>${badge(l)}</div><div class="v num ${v === null ? 'muted' : ''}">${v === null ? '–' : v}</div><div class="s">${s || ''}</div>${extra || ''}</div></div>`;
}
function tileFinestra(d) {
  const g = d.giorno, r = riga(d, 'finestra');
  if (!r) return fat('Finestra di bel tempo', null, 'non calcolata per questo giorno', '', '');
  const m = g.finestraMigliore, altre = (g.finestre || []).filter(f => f !== m && (!m || f.da !== m.da));
  const s = !m ? 'nessuna ora adatta' : m.ore === 24 ? 'nessun limite superato' : (g.finestraDopo.length ? r.nota.replace(/^[^,]*,\s*/, '') : 'fino a sera') + (altre.length ? ' · anche ' + altre.map(f => hh(f.da) + '–' + hh(f.a)).join(', ') : '');
  const so = MR.previsione.SOGLIE_FINESTRA;
  return fat('Finestra di bel tempo', !m ? 'Nessuna' : m.ore === 24 ? 'Tutto il giorno' : `${hh(m.da)}–${hh(m.a)}`, s,
    `${sogliePersonali() ? '<b>soglie tue:</b> ' : ''}pioggia sotto ${so.pioggia}%, temporali sotto ${so.temporali}%, vento sotto ${so.vento} km/h, visibilità oltre ${String(so.visibilita / 1000).replace('.', ',')} km`, !m ? 'nota' : '',
    '<button class="lnk" type="button" id="bSoglie">Cambia soglie</button>');
}
function tileTemporali(d) {
  const g = d.giorno, r = riga(d, 'temporali');
  if (!ok(g.probTemporale)) return fat('Temporali', null, 'dato non disponibile', '', '');
  const lv = r ? DAL_MOTORE[r.livello] || '' : '';
  const s = ok(g.temporaliDa) ? `dalle ${hh(g.temporaliDa)}:00${ok(g.temporaliPicco) && g.temporaliPicco !== g.temporaliDa ? ', picco ' + hh(g.temporaliPicco) + ':00' : ''}` : (r ? maiusc(r.valori.giudizio) : '');
  const cape = ok(g.capeMax) ? ` · CAPE ${mig(g.capeMax)}` : '';
  return fat('Temporali', `${n0(g.probTemporale)}<small>%</small>`, s, 'famiglie di modelli che li vedono · soglie 20, 40 e 60%' + cape, lv);
}
function tileVento(d) {
  const g = d.giorno, r = riga(d, 'vento'), l = S.l;
  if (!r) return fat('Vento', null, 'dato non disponibile', '', '');
  const lv = l.e ? lvV(g.vMax) : lvMax(DAL_MOTORE[r.livello] || '', lvR(g.rMax));
  return fat(l.e ? 'Vento in quota' : 'Vento', `${n0(g.vMax)}<small> km/h</small>`,
    `${r.valori.dir ? 'da ' + dirL(ROSA.indexOf(r.valori.dir) * 45) : ''}${!l.e && ok(g.rMax) ? ' · raffiche ' + n0(g.rMax) : ''}`,
    (l.e ? 'stima alla quota del posto (aria libera), raffiche in quota non disponibili' : 'a 10 m dal suolo') + ' · soglie 20/40/60 km/h, raffiche 50/70/90', lv);
}
function tileZero(d) {
  const g = d.giorno, q = d.quota;
  if (!ok(g.ztMin)) return fat('Zero termico', null, 'dato non disponibile', '', '');
  const s = !ok(q) ? '' : g.ztMin > q ? (ok(g.tmin) && g.tmin < 0 ? 'sopra il posto, gelo di notte' : 'sopra il posto') : g.ztMax < q ? 'sotto il posto: gelo' : 'scende sotto: rigelo';
  const lungo = !ok(q) ? '' : g.ztMin > q ? (ok(g.tmin) && g.tmin < 0 ? 'sopra il posto, ma al suolo di notte si gela (aria fredda che ristagna)' : 'sempre sopra il posto: niente gelo notturno') : g.ztMax < q ? 'sempre sotto il posto: si gela tutto il giorno' : 'scende sotto il posto: rigelo';
  return fat('Zero termico', `${mig(g.ztMin)}–${mig(g.ztMax)}<small> m</small>`, s, (lungo ? lungo + ' · ' : '') + 'ICON e GFS, ora per ora', '');
}
function tilePercepita(d) {
  const g = d.giorno, r = riga(d, 'percepita');
  if (!ok(g.taMin)) return fat('Temperatura percepita', null, 'dato non disponibile', '', '');
  const diff = ok(g.tmax) && ok(g.taMax) ? Math.round(g.tmax - g.taMax) : null;
  return fat('Temperatura percepita', `${n0(g.taMin)}° / ${n0(g.taMax)}°`, diff > 1 ? `${diff}° più fredda del reale` : 'come quella reale',
    (r && r.nota ? r.nota + ' · ' : diff > 1 ? `vento e umidità la fanno sembrare ${diff}° più fredda · ` : '') + 'stima ±2–3° · soglie −15° e −25°', r ? DAL_MOTORE[r.livello] || '' : '');
}
function tilePioggia(d) {
  const g = d.giorno, p = ok(g.prob1mm) ? g.prob1mm : g.giornata.prob;
  return fat('Pioggia', `${n1(g.mm)}<small> mm</small>`, ok(p) ? `probabilità ${n0(p)}%` : '', ok(g.prob1mm) ? testoScenari(d.modelli) : 'quota di modelli che la danno', '');
}
function dettagliato(d) {
  const g = d.giorno;
  const nomeGiorno = g.rel === 0 ? 'Oggi, ' + giornoLungo(g.data) : maiusc(giornoLungo(g.data));
  let h = `<section class="sec" style="margin-top:22px"><div class="sech"><h2>Sintesi per la gita</h2><span class="cap">${nomeGiorno}</span></div>
  <div class="avvisi" id="avvisi" aria-live="polite"></div>
  <div class="synwrap"><div class="syn">${tileFinestra(d)}${tileTemporali(d)}${tileVento(d)}${tileZero(d)}${tilePercepita(d)}${d.montagna ? `<div class="f" id="tVal">${icoSintesi('Valanghe')}<div class="fb"><div class="n"><span>Valanghe</span></div><div class="skel" style="height:26px;width:60%"></div><div class="s">bollettino in arrivo…</div></div></div>` : tilePioggia(d)}</div>
  ${profilo(d)}</div>
</section>`;
  const luce = d.luce;
  h += `<section class="sec"><div class="sech"><h2>Ora per ora</h2><span class="cap">${S.l.e ? 'alla quota del posto (aria libera)' : 'al suolo'} · media per famiglie di modelli · passa sopra o tocca un'ora per il dettaglio (con la tastiera: frecce ← →)</span></div>${timeline(d)}
  <div class="legend"><span><i class="sw" style="background:var(--mr-window)"></i>finestra di bel tempo</span><span><svg width="22" height="10" aria-hidden="true"><path d="M1 5h20" stroke="var(--mr-data-temp)" stroke-width="2"/></svg> temperatura</span><span><svg width="22" height="10" aria-hidden="true"><path d="M1 5h20" stroke="var(--mr-data-feel)" stroke-width="2" stroke-dasharray="4 3"/></svg> percepita</span><span><i class="sw" style="background:var(--mr-night)"></i>buio${luce ? ` · alba ${luce.alba}, tramonto ${luce.tramonto}` : ''}</span><span>○ △ ■ soglia superata</span></div></section>`;
  return h;
}
function profilo(d) {
  const g = d.giorno;
  if (!ok(g.ztMin) || !ok(d.quota)) return '<div></div>';
  return `<figure class="prof" style="margin:0"><div class="cap" style="font-weight:500;color:var(--mr-ink-2)">Profilo di quota</div><div class="fig" id="prof"></div><figcaption class="cap">Zero termico del giorno rispetto alla quota del posto</figcaption></figure>`;
}
function disegnaProfilo(d) {
  const el = $('#prof'); if (!el) return;
  const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
  const g = d.giorno, q = d.quota, zMin = g.ztMin, zMax = g.ztMax;
  const lo = Math.max(0, Math.floor((Math.min(q, zMin) - 600) / 500) * 500), hi = Math.ceil((Math.max(q, zMax) + 400) / 500) * 500;
  const y = m => 8 + (H - 16) * (1 - (m - lo) / (hi - lo)), ax = 44, passo = hi - lo > 3000 ? 1000 : 500;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Zero termico tra ${mig(zMin)} e ${mig(zMax)} metri; il posto è a ${mig(q)} metri">`;
  for (let m = lo; m <= hi; m += passo) s += `<line x1="${ax}" x2="${W}" y1="${y(m)}" y2="${y(m)}" stroke="var(--mr-line-soft)"/><text x="${ax - 6}" y="${y(m) + 4}" text-anchor="end" font-size="11" fill="var(--mr-ink-3)">${mig(m)}</text>`;
  // sagoma generica: serve solo a dare l'idea del pendio, il punto nero è il posto
  const xp = ax + (W - ax) * .62;
  s += `<path d="M${ax} ${H - 8} L${ax + (W - ax) * .25} ${y(lo + (q - lo) * .45)} L${ax + (W - ax) * .45} ${y(lo + (q - lo) * .7)} L${xp} ${y(q)} L${ax + (W - ax) * .85} ${y(lo + (q - lo) * .75)} L${W} ${y(lo + (q - lo) * .6)} L${W} ${H - 8}Z" fill="var(--mr-sunken)" stroke="var(--mr-ink-3)" stroke-width="1.2" stroke-linejoin="round"/>`;
  const hb = Math.max(2, y(zMin) - y(zMax));
  s += `<rect x="${ax}" y="${y(zMax)}" width="${W - ax}" height="${hb}" fill="var(--mr-accent-tint)" opacity=".85"/><line x1="${ax}" x2="${W}" y1="${y(zMin)}" y2="${y(zMin)}" stroke="var(--mr-accent)" stroke-width="2" stroke-dasharray="5 3"/><text x="${ax + 6}" y="${Math.max(14, y(zMax) - 5)}" font-size="12" font-weight="600" fill="var(--mr-accent-ink)">0 °C ${mig(zMin)}–${mig(zMax)} m</text>`;
  s += `<circle cx="${xp}" cy="${y(q)}" r="5" fill="var(--mr-ink)" stroke="var(--mr-surface)" stroke-width="1.5"/><text x="${xp}" y="${y(q) - 10}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--mr-ink-2)">posto ${mig(q)} m</text>`;
  el.innerHTML = s + '</svg>';
}
let curOre = null, curFin = null;
function timeline(d) {
  const O = d.ore, N = O.length, g = d.giorno;
  curOre = O; curFin = g.finestre || [];
  const now = d.adesso && g.rel === 0 ? O.findIndex(o => o.tempo === d.adesso.tempo) : -1;
  const lv = (l, t) => l ? `<span class="lv l-${l}">${LVSYM[l] === '○' ? '' : LVSYM[l]}${t}</span>` : `<span>${t}</span>`;
  const na = '<span class="na">–</span>';
  const row = (lab, sub, f, alto) => `<div class="lab">${lab}${sub ? `<small>${sub}</small>` : ''}</div>${O.map((o, i) => `<div class="c" ${alto ? `style="height:${alto}px"` : ''}>${f(o, i)}</div>`).join('')}`;
  let bg = O.map((o, i) => o.notte ? `<div class="bgc n" style="left:calc(var(--mr-col-label) + ${i}*var(--mr-col));width:var(--mr-col)"></div>` : '').join('');
  if (now >= 0) bg += `<div class="bgc now" style="left:calc(var(--mr-col-label) + ${now}*var(--mr-col));width:var(--mr-col)"></div>`;
  const wseg = curFin.map(w => `<div class="wseg ${w.ore < 3 ? 'ww' : ''}" style="left:calc(${w.da}*var(--mr-col) + 3px);width:calc(${w.ore}*var(--mr-col) - 6px)" title="Finestra ${hh(w.da)}–${hh(w.a)}">${w.ore >= 3 ? 'Finestra ' + hh(w.da) + '–' + hh(w.a) : ''}</div>`).join('');
  const esposto = S.l.e, raff = !esposto && O.some(o => ok(o.R)), passato = g.rel < 0;
  return `<div class="tlw"><div class="tl" id="tl" tabindex="0" role="region" aria-label="Tabella ora per ora, scorre in orizzontale. Frecce sinistra e destra per il dettaglio di ogni ora"><div class="tlg" id="tlg" style="grid-template-columns:var(--mr-col-label) repeat(${N},var(--mr-col))">${bg}<div class="hov" id="hov"></div>
  <div class="lab">Ora</div>${O.map((o, i) => `<div class="c hr ${i === now ? 'now' : ''}">${hh(o.h)}</div>`).join('')}
  <div class="lab">Finestra<small>bel tempo</small></div><div class="full" style="height:34px">${passato ? '<span class="cap" style="position:absolute;left:10px;top:8px">non calcolata per i giorni passati</span>' : wseg || '<span class="cap" style="position:absolute;left:10px;top:8px">nessuna ora sotto tutte le soglie</span>'}</div>
  ${row('Cielo', '', o => gl(o.simbolo, 26, o.notte), 40)}
  <div class="lab">Temperatura<small>°C, vera e percepita</small></div><div class="full"><div class="chart" id="cT" style="height:120px"></div></div>
  ${row('Temperatura', '°C', o => ok(o.T) ? `<span class="val">${n0(ok(o.Tc) ? o.Tc : o.T)}</span>` : na)}
  ${row('Percepita', '°C', o => ok(o.TA) ? lv(lvTA(o.TA), n0(o.TA)) : na)}
  <div class="lab">Pioggia<small>probabilità %</small></div><div class="full"><div class="chart" id="cP" style="height:56px"></div></div>
  ${row('Pioggia', 'mm', o => ok(o.P) ? (o.P >= 0.1 ? `<span>${n1(o.P)}</span>` : '<span class="na">0</span>') : na)}
  ${row('Temporali', '%', o => ok(o.TS) ? lv(lvTS(o.TS), n0(o.TS)) : na)}
  ${row(esposto ? 'Vento in quota' : 'Vento', 'km/h', o => ok(o.V) ? `${lv(lvV(o.V), n0(o.V))}${freccia(o.DIR, 12)}` : na, 44)}
  ${raff ? row('Raffiche', 'km/h', o => ok(o.R) ? lv(lvR(o.R), n0(o.R)) : na) : ''}
  ${row('Zero termico', 'm', o => ok(o.ZT) ? `<span class="cap num">${mig(o.ZT)}</span>` : na)}
  ${row('Nuvole', '%', o => ok(o.C) ? n0(o.C) : na)}
  ${row('Umidità', '%, relativa', o => ok(o.UR) ? n0(o.UR) : na)}
  ${row('Visibilità', 'km', o => ok(o.VIS) ? lv(lvVIS(o.VIS), o.VIS >= 10000 ? n0(o.VIS / 1000) : n1(o.VIS / 1000)) : na)}
  </div></div><div class="tip" id="tip" role="status"></div></div>`;
}
function disegnaGrafici() {
  const O = curOre, cT = $('#cT'), cP = $('#cP'); if (!O || !cT) return;
  const N = O.length, Wd = cT.clientWidth, Ht = cT.clientHeight, col = Wd / N;
  const T = O.map(o => ok(o.Tc) ? o.Tc : o.T), TA = O.map(o => o.TA);
  const tutti = T.concat(TA).filter(ok); if (!tutti.length) return;
  const lo = Math.floor(Math.min(...tutti) / 5) * 5 - 1, hi = Math.ceil(Math.max(...tutti) / 5) * 5 + 1, y = v => 8 + (Ht - 16) * (1 - (v - lo) / (hi - lo)), x = h => col * h + col / 2;
  const Tv = T.filter(ok), TAv = TA.filter(ok);
  let s = `<svg width="${Wd}" height="${Ht}" role="img" aria-label="Temperatura da ${n0(Math.min(...Tv))} a ${n0(Math.max(...Tv))} gradi${TAv.length ? ', percepita da ' + n0(Math.min(...TAv)) + ' a ' + n0(Math.max(...TAv)) : ''}">`;
  for (let v = Math.ceil(lo / 5) * 5; v <= hi; v += 5) s += `<line x1="0" x2="${Wd}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? 'var(--mr-ink-3)' : 'var(--mr-line-soft)'}" ${v === 0 ? 'stroke-dasharray="2 3"' : ''}/><text x="4" y="${y(v) - 3}" font-size="11" fill="var(--mr-ink-3)">${n0(v)}°</text>`;
  const path = a => { let p = '', su = false; a.forEach((v, h) => { if (!ok(v)) { su = false; return; } p += (su ? 'L' : 'M') + x(h).toFixed(1) + ' ' + y(v).toFixed(1); su = true; }); return p; };
  s += `<path d="${path(TA)}" fill="none" stroke="var(--mr-data-feel)" stroke-width="2" stroke-dasharray="5 4"/><path d="${path(T)}" fill="none" stroke="var(--mr-data-temp)" stroke-width="2"/>`;
  const iM = T.indexOf(Math.max(...Tv));
  s += `<circle cx="${x(iM)}" cy="${y(T[iM])}" r="4" fill="var(--mr-data-temp)" stroke="var(--mr-surface)" stroke-width="2"/><text x="${Math.min(Wd - 30, Math.max(30, x(iM)))}" y="${y(T[iM]) - 9}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--mr-ink)">max ${n0(T[iM])}°</text>`;
  if (TAv.length) { const im = TA.indexOf(Math.min(...TAv)); s += `<circle cx="${x(im)}" cy="${y(TA[im])}" r="4" fill="var(--mr-data-feel)" stroke="var(--mr-surface)" stroke-width="2"/><text x="${x(im) > Wd - 120 ? x(im) - 6 : x(im) + 6}" y="${Math.min(Ht - 4, y(TA[im]) + 18)}" text-anchor="${x(im) > Wd - 120 ? 'end' : 'start'}" font-size="12" font-weight="600" fill="var(--mr-accent-ink)">percepita ${n0(TA[im])}°</text>`; }
  cT.innerHTML = s + '</svg>';
  const Hp = cP.clientHeight, yp = v => Hp - 4 - (Hp - 18) * v / 100, P = O.map(o => o.prob);
  const pv = P.filter(ok);
  let p = `<svg width="${Wd}" height="${Hp}" role="img" aria-label="${pv.length ? 'Probabilità di pioggia massima ' + n0(Math.max(...pv)) + ' per cento' : 'Probabilità di pioggia non disponibile'}"><line x1="0" x2="${Wd}" y1="${Hp - 4}" y2="${Hp - 4}" stroke="var(--mr-line)"/>`;
  P.forEach((v, h) => { if (!ok(v) || v < 1) return; const bx = col * h + col * .22, bw = col * .56, top = yp(v), bh = Hp - 4 - top; p += `<path d="M${bx} ${Hp - 4}V${top + Math.min(4, bh)}q0-4 4-4h${bw - 8}q4 0 4 4V${Hp - 4}z" fill="var(--mr-data-rain)"/>`; p += `<text x="${bx + bw / 2}" y="${top - 3}" text-anchor="middle" font-size="11" fill="var(--mr-ink-2)">${n0(v)}%</text>`; /* sempre, anche se bassa (8/12/2026) */ });
  cP.innerHTML = p + '</svg>';
}
function sopra(e) {
  const tl = $('#tl'), g = $('#tlg'), hov = $('#hov'), tip = $('#tip'); if (!tl || !curOre) return;
  const lab = g.querySelector('.lab').offsetWidth, N = curOre.length, col = (g.offsetWidth - lab) / N;
  const rect = tl.getBoundingClientRect(), rx = e.clientX - rect.left + tl.scrollLeft - lab, i = Math.floor(rx / col);
  if (rx < 0 || i < 0 || i >= N || e.clientX - rect.left < lab) { nascondiOra(); return; }
  const wr = $('.tlw').getBoundingClientRect();
  mostraOra(i, e.clientX - wr.left, e.clientY - wr.top);
}
function nascondiOra() {
  const t = $('#tip'), h = $('#hov');
  if (t) { t.style.display = 'none'; delete t.dataset.i; }
  if (h) h.style.display = 'none';
}
// dettaglio di un'ora: lo usano mouse, tocco e tastiera (revisione 8/12/2026). px, py: posizione dentro .tlw
function mostraOra(i, px, py) {
  const g = $('#tlg'), hov = $('#hov'), tip = $('#tip'); if (!g || !curOre || !curOre[i]) return;
  const lab = g.querySelector('.lab').offsetWidth, col = (g.offsetWidth - lab) / curOre.length;
  const o = curOre[i]; hov.style.display = 'block'; hov.style.left = (lab + i * col) + 'px';
  const fx = { pioggia: 'pioggia', temporali: 'temporali', vento: 'vento', visibilita: 'visibilità', buio: 'buio' };
  // si riscrive solo quando cambia l'ora: il lettore di schermo non ripete lo stesso dettaglio a ogni movimento del mouse
  if (tip.dataset.i !== String(i)) { tip.dataset.i = i; tip.innerHTML = `<b>${hh(o.h)}:00 · ${esc(nomeSimbolo(o.simbolo))}</b>${S.rel < 0 ? ' · ricostruito' : o.F ? ' · <span style="color:#9fd3b0">in finestra</span>' : o.FX && o.FX.length ? ' · fuori per ' + o.FX.map(x => fx[x]).join(', ') : ''}<dl>
  <dt>Temperatura</dt><dd>${n0(ok(o.Tc) ? o.Tc : o.T)}°</dd><dt>Percepita</dt><dd>${n0(o.TA)}°</dd><dt>Pioggia</dt><dd>${ok(o.prob) ? n0(o.prob) + '% · ' : ''}${n1(o.P)} mm</dd><dt>Temporali</dt><dd>${n0(o.TS)}%</dd>
  <dt>${S.l.e ? 'Vento in quota' : 'Vento'}</dt><dd>${n0(o.V)} km/h ${dirS(o.DIR)}</dd>${ok(o.R) && !S.l.e ? `<dt>Raffiche</dt><dd>${n0(o.R)} km/h</dd>` : ''}<dt>Zero termico</dt><dd>${mig(o.ZT)} m</dd><dt>Umidità</dt><dd>${ok(o.UR) ? n0(o.UR) + '%' : '–'}</dd><dt>Visibilità</dt><dd>${ok(o.VIS) ? n1(o.VIS / 1000) + ' km' : '–'}</dd></dl>`; }
  tip.style.display = 'block';
  const larga = $('.tlw').clientWidth; let lx = px + 16; if (lx + 230 > larga) lx = px - 246;
  tip.style.left = Math.max(0, lx) + 'px'; tip.style.top = Math.max(0, py - 40) + 'px';
}
// tastiera sulla tabella ora per ora: ← → un'ora, Home / Fine prima e ultima, Esc chiude
function tastiOra(e) {
  const tl = $('#tl'), g = $('#tlg'), tip = $('#tip'); if (!tl || !g || !curOre) return;
  const N = curOre.length, cur = tip && tip.dataset.i !== undefined ? +tip.dataset.i : -1;
  let i;
  if (e.key === 'Escape') { if (cur >= 0) { e.preventDefault(); nascondiOra(); } return; }
  if (e.key === 'ArrowRight') i = cur < 0 ? Math.max(0, curOre.findIndex(o => o.h === new Date().getHours())) : Math.min(N - 1, cur + 1);
  else if (e.key === 'ArrowLeft') i = cur < 0 ? Math.max(0, curOre.findIndex(o => o.h === new Date().getHours())) : Math.max(0, cur - 1);
  else if (e.key === 'Home') i = 0;
  else if (e.key === 'End') i = N - 1;
  else return;
  e.preventDefault();
  const lab = g.querySelector('.lab').offsetWidth, col = (g.offsetWidth - lab) / N, x = lab + i * col;
  // la colonna scelta resta visibile, non coperta dall'etichetta fissa a sinistra
  if (x - tl.scrollLeft < lab) tl.scrollLeft = x - lab;
  else if (x + col - tl.scrollLeft > tl.clientWidth) tl.scrollLeft = x + col - tl.clientWidth;
  mostraOra(i, x - tl.scrollLeft + col, 70);
}
function giornaliero(d) {
  const g = d.giorno, p = ok(g.prob1mm) ? g.prob1mm : g.giornata.prob;
  const aff = g.affidabilita, lvA = aff === 'bassa' ? 'nota' : '';
  return `<section class="sec" style="margin-top:22px"><div class="sech"><h2>${maiusc(giornoLungo(g.data))} · previsione del giorno</h2><span class="cap nota-cielo">oltre dopodomani l'ora esatta è poco sicura: solo valori giornalieri</span></div>
  <div class="syn">${fat('Temperatura', `${n0(g.tmax)}° / ${n0(g.tmin)}°`, S.l.e ? 'alla quota del posto' : 'al suolo', 'media per famiglie', '')}
  ${fat('Pioggia di almeno 1 mm', ok(p) ? `${n0(p)}<small>%</small>` : null, `${n1(g.mm)} mm in media`, ok(g.prob1mm) ? testoScenari(d.modelli) : 'quota di modelli che la danno', '')}
  ${fat('Affidabilità', aff ? maiusc(aff) : null, ok(g.scarto) ? `le previsioni differiscono di ${n1(g.scarto)}°` : '', `alta sotto ${n1(MR.previsione.REGOLE.sogliaAlta)}°, bassa sopra ${n1(MR.previsione.REGOLE.sogliaBassa)}°`, lvA)}
  ${tileTemporali(d)}${tileVento(d)}${tileZero(d)}</div></section>`;
}
function passato(d) {
  const g = d.giorno;
  return `<section class="sec" style="margin-top:22px"><div class="sech"><h2>${maiusc(giornoLungo(g.data))} · com'è andata</h2><span class="cap">misure della stazione dove c'è, altrimenti ricostruzione del servizio</span></div>
  <div class="scroll" tabindex="0" role="region" aria-label="Tabella, scorre in orizzontale"><table class="t"><thead><tr><th></th><th>Min</th><th>Max</th><th>Pioggia</th></tr></thead><tbody><tr><td>Ricostruito ${S.l.e ? 'alla quota del posto' : 'al posto'}</td><td>${n0(g.tmin)}°</td><td>${n0(g.tmax)}°</td><td>${n1(g.mm)} mm</td></tr><tr id="rStaz"><td colspan="4" class="cap">Cerco una stazione vicina…</td></tr></tbody></table></div></section>
  <section class="sec"><div class="sech"><h2>Ora per ora</h2><span class="cap">ricostruito dai modelli, non misurato · ${S.l.e ? 'alla quota del posto (aria libera)' : 'al suolo'} · passa sopra o tocca un'ora per il dettaglio (con la tastiera: frecce ← →)</span></div>${timeline(d)}
  <div class="legend"><span><svg width="22" height="10" aria-hidden="true"><path d="M1 5h20" stroke="var(--mr-data-temp)" stroke-width="2"/></svg> temperatura</span><span><svg width="22" height="10" aria-hidden="true"><path d="M1 5h20" stroke="var(--mr-data-feel)" stroke-width="2" stroke-dasharray="4 3"/></svg> percepita</span><span><i class="sw" style="background:var(--mr-night)"></i>buio${d.luce ? ` · alba ${d.luce.alba}, tramonto ${d.luce.tramonto}` : ''}</span><span>○ △ ■ soglia superata</span></div></section>`;
}
// Pagella della pioggia (9/12/2026): cosa dice dati/verifica/pioggia.json, rifatto ogni mattina su GitHub.
function pagellaPioggia() {
  const dm = x => +x.slice(8, 10) + '/' + +x.slice(5, 7);
  const j = MR.previsione.PAGELLA, R = MR.previsione.REGOLE;
  if (!j || !j.metodi) return '';
  const inUso = R.pesiFamiglie ? 'pesata' : R.pesoRisoluzione ? 'maglia' : 'famiglie';
  const m = j.metodi[inUso] || j.metodi.famiglie, v = j.metodi.vecchio;
  const meglio = v && m && v.brier ? Math.round((1 - m.brier / v.brier) * 100) : null;
  const sc = j.scenari && j.scenari.casi ? `<p class="cap">Scenari (ensemble): verificati ${j.scenari.giorni} giorni, errore ${n2(j.scenari.brier)} contro ${n2(j.scenari.brier_modelli)} dei modelli.</p>` : '<p class="cap">Scenari (ensemble): la verifica si riempie un giorno alla volta, perché l’archivio non li conserva.</p>';
  return `<details><summary><h3>Pagella della pioggia</h3><span class="r">${m ? 'azzeccati ' + m.giusti_pct + '% dei giorni' : ''}</span></summary><div class="dbody">
  <p style="margin:0">Ultimi ${Math.round((Date.parse(j.al) - Date.parse(j.dal)) / 864e5) + 1} giorni su ${j.stazioni} pluviometri di ${esc(j.rete)} (${dm(j.dal)} – ${dm(j.al)}), previsione fatta il giorno prima: "piove almeno ${n1(j.soglia_mm)} mm".</p>
  <div class="scroll"><table class="t"><thead><tr><th>Metodo</th><th>Giorni giusti</th><th>Piogge prese</th><th>Falsi allarmi</th></tr></thead><tbody>
  ${m ? `<tr><td><b>Nuovo</b> (in uso)</td><td>${m.giusti_pct}%</td><td>${m.presi_pct}%</td><td>${m.falsi_pct}%</td></tr>` : ''}
  ${v ? `<tr><td>Vecchio</td><td>${v.giusti_pct}%</td><td>${v.presi_pct}%</td><td>${v.falsi_pct}%</td></tr>` : ''}
  </tbody></table></div>
  <p class="cap">Nuovo: ${esc(m ? m.nome : '')}. Vecchio: ${esc(v ? v.nome : '')}.</p>
  ${ok(meglio) ? `<p class="cap">Errore sulla probabilità (Brier): ${meglio > 0 ? meglio + '% più basso' : 'non più basso'} del metodo vecchio.</p>` : ''}
  <p class="cap">Regole scelte dalla pagella: simbolo di pioggia da ${R.sogliaSimbolo}% · modelli a maglie fitte più pesanti: ${R.pesoRisoluzione ? 'sì' : 'no'} · famiglie pesate: ${R.pesiFamiglie ? 'sì' : 'no, tutte uguali'} (${esc(R.fonte)}).</p>
  ${sc}</div></details>`;
}
// come si calcola lo scarto del giorno (9/12/2026)
function testoScarto(g) {
  const R = MR.previsione.REGOLE;
  const fam = ok(g.scartoFam) ? `tra le famiglie (senza la più calda e la più fredda) ${n1(g.scartoFam)}°` : '';
  const ens = ok(g.scartoEns) ? `tra gli scenari ${n1(g.scartoEns)}°` : '';
  const usa = R.misuraAffidabilita === 'scenari' && ok(g.scartoEns) ? 'conta lo scarto degli scenari'
    : R.misuraAffidabilita === 'media' && ok(g.scartoEns) && ok(g.scartoFam) ? 'conta la media dei due' : 'conta lo scarto tra le famiglie';
  return `Scarto sulla massima: ${[fam, ens].filter(Boolean).join(', ') || 'non disponibile'}; ${usa}. Alta sotto ${n1(R.sogliaAlta)}°, bassa sopra ${n1(R.sogliaBassa)}° (${esc(R.fonteAffidabilita)}).`;
}
// pagella dell'affidabilità (9/12/2026): quanto ha sbagliato davvero la massima con ogni livello di affidabilità
function pagellaAffidabilita() {
  const dm = x => +x.slice(8, 10) + '/' + +x.slice(5, 7);
  const j = MR.previsione.PAGELLA_AFF;
  if (!j || !j.livelli) return '';
  const L = j.livelli, riga = (n, x) => x && ok(x.errore) ? `<tr><td>${n}</td><td>${x.casi_pct}%</td><td>${n1(x.errore)}°</td></tr>` : '';
  const ms = j.misure || {}, v = ms.vecchio, f = ms.famiglie;
  return `<details><summary><h3>Pagella dell’affidabilità</h3><span class="r">errore tipico ${n1(j.errore_tipico)}°</span></summary><div class="dbody">
  <p style="margin:0">Ultimi ${Math.round((Date.parse(j.al) - Date.parse(j.dal)) / 864e5) + 1} giorni su ${j.stazioni} stazioni di ${esc(j.rete)} (${dm(j.dal)} – ${dm(j.al)}): massima prevista 1 e 3 giorni prima contro quella misurata.</p>
  <div class="scroll"><table class="t"><thead><tr><th>Affidabilità</th><th>Giorni</th><th>Errore medio</th></tr></thead><tbody>${riga('Alta', L.alta)}${riga('Media', L.media)}${riga('Bassa', L.bassa)}</tbody></table></div>
  ${v && f && ok(v.legame) && ok(f.legame) ? `<p class="cap">Quanto lo scarto segue l’errore vero (0 = per niente, 1 = sempre): metodo nuovo ${n2(f.legame)}, vecchio ${n2(v.legame)}.</p>` : ''}
  <p class="cap">Scenari (ensemble): ${j.giorni_scenari ? 'archiviati ' + j.giorni_scenari + ' giorni; entrano in gara dopo qualche settimana.' : 'l’archivio si riempie un giorno alla volta.'}</p></div></details>`;
}
function esperto(d) {
  const g = d.giorno, F = d.famiglie.filter(f => ok(f.min));
  const lo = Math.floor(Math.min(...F.map(f => f.min), 0)) - 1, hi = Math.ceil(Math.max(...F.map(f => f.max), 1)) + 1, pc = v => (v - lo) / (hi - lo) * 100;
  const ep = d.errori_provati, c = d.corretto;
  let corr = 'Nessuna correzione: si mostra la media dei modelli.';
  if (c) corr = `${c.daStazione ? 'Corretta con la stazione' : 'Minima e massima corrette con le misure di'} <b>${esc(c.stazione)}</b>: massima ${n0(c.tmax)}°, minima ${n0(c.tmin)}° (media dei modelli ${n0(g.tmax)}° / ${n0(g.tmin)}°).`;
  if (ep && ep.min) corr += ` Negli ultimi ${ep.giorni} giorni, con ${ep.anticipo} ${ep.anticipo === 1 ? 'giorno' : 'giorni'} di anticipo, l'errore medio sulla massima è stato ${n1(ep.max.corretta)}° con la correzione e ${n1(ep.max.semplice)}° con la media semplice.`;
  else if (ep && ep.ora) corr += ` Errore medio ora per ora: ${n1(ep.ora.corretta)}° con la correzione, ${n1(ep.ora.semplice)}° con la media semplice.`;
  const altri = d.gita.filter(r => !['finestra', 'vento', 'percepita', 'temporali', 'zero'].includes(r.k));
  const st = d.storico;
  return `<details open><summary><h3>Affidabilità e modelli</h3><span class="r">${g.affidabilita || '–'}${ok(g.scarto) ? ' · scarto ' + n1(g.scarto) + '°' : ''}</span></summary><div class="dbody"><div class="scroll" tabindex="0" role="region" aria-label="Tabella, scorre in orizzontale"><table class="t"><thead><tr><th>Famiglia</th><th>Modelli</th><th>Min</th><th style="width:40%;text-align:left">Escursione del giorno</th><th>Max</th></tr></thead><tbody>${F.map(f => `<tr${f.completa === false ? ' class="fuori"' : ''}><td>${esc(f.nome)}${f.completa === false ? ' <span class="cap">giorno incompleto, non contata</span>' : ''}</td><td>${f.modelli}</td><td>${n0(f.min)}°</td><td><div class="rng"><i style="left:${pc(f.min)}%;width:${Math.max(1, pc(f.max) - pc(f.min))}%"></i></div></td><td>${n0(f.max)}°</td></tr>`).join('')}</tbody></table></div>
  <p class="cap">${testoScarto(g)}</p>
  <p class="cap">${d.modelli.quanti} modelli in ${d.modelli.famiglie} famiglie${d.modelli.ensemble ? ' · ' + testoScenari(d.modelli) : ''}: ${esc(d.modelli.nomi.map(nomeModello).join(', '))}.</p></div></details>
  ${pagellaPioggia()}${pagellaAffidabilita()}
  <details><summary><h3>Temperatura corretta</h3><span class="r">${c && !c.uguale ? 'corretta ' + n0(c.tmax) + '° · media ' + n0(g.tmax) + '°' : c ? 'uguale alla media' : 'non disponibile'}</span></summary><div class="dbody"><p style="margin:0">${corr}</p></div></details>
  ${altri.length ? `<details><summary><h3>Altri valori del giorno</h3><span class="r">${altri.length} voci</span></summary><div class="dbody scroll"><table class="t"><tbody>${altri.map(r => `<tr><td>${esc(r.nome)}</td><td style="text-align:left">${valoreGita(r)}</td><td style="text-align:left;white-space:normal">${r.livello ? badge(DAL_MOTORE[r.livello]) + ' ' : ''}<span class="cap">${esc(r.nota)}</span></td></tr>`).join('')}</tbody></table></div></details>` : ''}
  ${d.montagna ? `<details id="dVal"><summary><h3>Valanghe</h3><span class="r" id="rVal">in arrivo…</span></summary><div class="dbody" id="bVal"></div></details>` : ''}
  <details id="dStaz"><summary><h3>Stazione vicina</h3><span class="r" id="rStazS">in arrivo…</span></summary><div class="dbody" id="bStaz"></div></details>
  ${st ? `<details><summary><h3>Com'è andata</h3><span class="r">ultimi 3, 7, 14, 30 giorni</span></summary><div class="dbody scroll"><table class="t"><thead><tr><th>Periodo</th><th>Giorni di pioggia</th><th>mm</th><th>Ore di sole</th><th>Min media</th><th>Max media</th><th>Raffica max</th></tr></thead><tbody>${st.periodi.map(p => `<tr><td>${p.giorni} giorni</td><td>${p.giorniPioggia}</td><td>${n0(p.mm)}</td><td>${n0(p.oreSole)}</td><td>${n0(p.mediaMin)}°</td><td>${n0(p.mediaMax)}°</td><td>${ok(p.rafficaMax) ? n0(p.rafficaMax) + ' km/h' : '–'}</td></tr>`).join('')}</tbody></table><p class="cap">Ricostruzione del servizio (non misure), al posto.</p></div></details>` : ''}`;
}
function valoreGita(r) {
  const v = r.valori;
  switch (r.k) {
    case 'neve': return [v.frescaCm > 0.5 ? n0(v.frescaCm) + ' cm fresca' : '', ok(v.quotaNeve) ? 'quota neve ' + mig(v.quotaNeve) + ' m' : '', ok(v.mantoCm) ? 'al suolo ' + n0(v.mantoCm) + ' cm' : ''].filter(Boolean).join(' · ') || '–';
    case 'rigelo': return 'sì';
    case 'gelo': return 'tutto il giorno';
    case 'visibilita': return ok(v.metri) ? (v.metri >= 10000 ? 'oltre 10 km' : n1(v.metri / 1000) + ' km') : '–';
    case 'sole': return n1(v.ore) + ' ore' + (v.luce ? ` · alba ${v.luce.alba}, tramonto ${v.luce.tramonto}` : '');
    case 'uv': return n0(v.max);
    case 'mare': return 'onde fino a ' + n1(v.ondeMax) + ' m' + (ok(v.acqua) ? ' · acqua ' + n0(v.acqua) + '°' : '');
    default: return '';
  }
}
async function caricaValanghe(d) {
  if (!d.montagna) return;
  const vista = vistaAttuale, rel = S.rel;
  let vl, errore = null;
  try { vl = await MR.scheda.valanghePosto(S.l, S.v, d.giorno); } catch (e) { errore = e; }
  if (vista !== vistaAttuale || rel !== S.rel) return;
  const t = $('#tVal'), r = $('#rVal'), b = $('#bVal');
  const link = '<a href="https://avalanches.org">bollettino ufficiale EAWS</a>';
  let v = null, s = '', th = link, lv = '', rr = '', bb = '';
  if (errore) { v = 'Non arrivato'; s = 'Bollettino EAWS non raggiungibile.'; th = 'riapri la scheda più tardi · ' + link; rr = 'non arrivato'; bb = 'Il bollettino EAWS non ha risposto. ' + link; }
  else if (!vl) { const fuori = d.giorno.rel !== 0 && d.giorno.rel !== 1; v = fuori ? 'Solo oggi e domani' : 'Zona non nota'; s = fuori ? '' : 'cerca la cima o il paese vicino'; rr = 'non disponibile'; bb = s + '. ' + link; }
  else if (vl.link && !vl.zona) { v = 'Fuori Italia'; s = 'il motore legge solo le zone italiane'; rr = 'solo collegamento'; bb = 'Consulta il ' + link + '.'; }
  else if (!vl.grado) { v = 'Non emesso'; s = 'nessun bollettino oggi per la zona ' + esc(vl.zona); rr = 'non emesso'; bb = 'Zona ' + esc(vl.zona) + ': nessun grado pubblicato. ' + link; }
  else { v = `${vl.grado}<small> ${esc(vl.nome)}</small>`; s = 'zona ' + esc(vl.zona); lv = vl.grado >= 4 ? 'all' : vl.grado === 3 ? 'att' : vl.grado === 2 ? 'nota' : ''; rr = 'grado ' + vl.grado + ' · ' + vl.nome; bb = `Zona ${esc(vl.zona)}: grado massimo ${vl.grado} (${esc(vl.nome)}). Il motore legge solo il grado massimo: problemi valanghivi, quote ed esposizioni sono nel ${link}.`; }
  if (t) t.outerHTML = fat('Valanghe', v, s, th, lv, `<a class="lnk" href="https://avalanches.org">bollettino EAWS</a>`).replace('<div class="f', '<div id="tVal" class="f');
  if (r) r.textContent = rr;
  if (b) b.innerHTML = `<p style="margin:0">${bb}</p>`;
}
async function caricaStazione(d) {
  const vista = vistaAttuale, rel = S.rel;
  let st, errore = null;
  try { st = await MR.scheda.stazione(S.l, S.v); } catch (e) { errore = e; }
  if (vista !== vistaAttuale || rel !== S.rel) return;
  const r = $('#rStazS'), b = $('#bStaz'), rp = $('#rStaz');
  if (errore || !st) {
    const t = errore ? 'Misure della stazione non arrivate.' : 'Nessuna stazione adatta vicino a questo posto.';
    if (r) r.textContent = errore ? 'non arrivata' : 'nessuna';
    if (b) b.innerHTML = `<p style="margin:0">${t}</p>`;
    if (rp) rp.innerHTML = `<td colspan="4" class="cap">${t}</td>`;
    return;
  }
  if (r) r.textContent = st.stazione + ' · ' + n0(st.km) + ' km';
  if (b) b.innerHTML = `<div class="scroll" tabindex="0" role="region" aria-label="Tabella, scorre in orizzontale"><table class="t"><thead><tr><th>Giorno</th><th>Min misurata</th><th>Max misurata</th><th>Pioggia misurata</th><th>Min ricostruita</th><th>Max ricostruita</th></tr></thead><tbody>${st.giorni.map(x => `<tr><td>${giornoBreve(x.data)}</td><td>${n0(x.misurata.tmin)}°</td><td>${n0(x.misurata.tmax)}°</td><td>${ok(x.misurata.mm) ? n1(x.misurata.mm) + ' mm' : '–'}</td><td>${n0(x.ricostruita.tmin)}°</td><td>${n0(x.ricostruita.tmax)}°</td></tr>`).join('')}</tbody></table></div>
  <p class="cap">${esc(st.stazione)}${ok(st.quota) ? ', ' + mig(st.quota) + ' m' : ''}, a ${n0(st.km)} km${st.descrizione ? ' · ' + esc(st.descrizione) : ''}. ${st.usataPerCorreggere ? 'Usata per correggere la previsione' : 'Non corregge la previsione'}: ${esc(st.motivo)}.</p>`;
  if (rp) { const x = st.giorni.find(y => y.data === d.giorno.data); rp.innerHTML = x ? `<td>Misurato a ${esc(st.stazione)}${ok(st.quota) ? ' (' + mig(st.quota) + ' m)' : ''}</td><td>${n0(x.misurata.tmin)}°</td><td>${n0(x.misurata.tmax)}°</td><td>${ok(x.misurata.mm) ? n1(x.misurata.mm) + ' mm' : '–'}</td>` : `<td colspan="4" class="cap">Nessuna misura di ${esc(st.stazione)} per questo giorno.</td>`; }
}
function collegaScheda(d) {
  const bp = $('#bPref'), bc = $('#bConf'), br = $('#bRiprova');
  if (bp) bp.onclick = () => { MR.preferiti.cambia(S.l); const on = MR.preferiti.contiene(S.l); bp.outerHTML = bottonePref(on); annuncia(on ? 'Aggiunto ai preferiti' : 'Tolto dai preferiti'); collegaScheda(d); };
  if (bc) bc.onclick = () => { MR.confronto.cambia(S.l); const on = MR.confronto.contiene(S.l); bc.outerHTML = bottoneConf(on); annuncia(on ? 'Aggiunto al confronto' : 'Tolto dal confronto'); collegaScheda(d); };
  if (br) br.onclick = () => { S.v = null; vScheda(S.codice); };
  const bi = $('#bIndietro');
  if (bi) bi.onclick = () => { if (navigatoDentro) history.back(); else location.hash = '#home'; };
  const bs = $('#bSoglie');
  if (bs) bs.onclick = () => dialogoSoglie(() => { ricalcolaFinestre(S.v); disegnaScheda(); $('#bSoglie')?.focus(); });
  if (!d) return;
  const days = $('#days');
  if (days) {
    days.onclick = e => { const b = e.target.closest('[data-day]'); if (!b) return; S.rel = +b.dataset.day; const sl = days.scrollLeft; disegnaScheda(); const nd = $('#days'); if (nd) nd.scrollLeft = sl; $('[data-day="' + S.rel + '"]')?.focus({ preventScroll: true }); };
    const sel = days.querySelector('[aria-pressed=true]');
    if (sel) days.scrollLeft = Math.max(0, telefono() ? sel.getBoundingClientRect().right - days.getBoundingClientRect().right + 12 : sel.offsetLeft - days.offsetLeft - 120);
  }
  const tl = $('#tl');
  if (tl) {
    tl.addEventListener('mousemove', sopra);
    tl.addEventListener('click', sopra); // sul telefono: un tocco mostra il dettaglio dell'ora
    tl.addEventListener('keydown', tastiOra);
    tl.addEventListener('blur', nascondiOra);
    tl.addEventListener('mouseleave', nascondiOra);
    const now = tl.querySelector('.hr.now');
    if (now) tl.scrollLeft = Math.max(0, now.offsetLeft - 220);
    else if (tl.clientWidth < tl.scrollWidth) { // senza "adesso": dall'inizio della finestra migliore o dalle 7
      const col = (tl.scrollWidth - tl.querySelector('.lab').offsetWidth) / d.ore.length, m = d.giorno.finestraMigliore;
      tl.scrollLeft = Math.max(0, (m && m.ore < 24 ? m.da : 7) * col - col / 2);
    }
  }
  requestAnimationFrame(() => { disegnaGrafici(); disegnaProfilo(d); });
  caricaValanghe(d);
  caricaStazione(d);
  caricaAvvisi(d);
}
// Allerte ufficiali e pioggia delle prossime 3 ore (9/12/2026), sopra la sintesi. Arrivano a parte: la scheda non le aspetta.
async function caricaAvvisi(d) {
  const vista = vistaAttuale, rel = S.rel, l = S.l, g = d.giorno;
  const [al, pr] = await Promise.all([
    MR.allerte.perPosto(l).catch(() => undefined),
    g.rel === 0 ? MR.prossime.perPosto(l).catch(() => null) : Promise.resolve(null),
  ]);
  if (vista !== vistaAttuale || rel !== S.rel) return;
  const box = $('#avvisi'); if (!box) return;
  const CL = { nota: 'l-nota', attenzione: 'l-att', allarme: 'l-all' }, righe = [];
  const a = al && al.giorni[g.data];
  if (a && a.massimo > 0) righe.push(`<span class="badge ${CL[a.livelloGita]}">Allerta ${a.colore} per rischio ${esc(a.rischi.join(' e '))}</span> <span class="cap">Protezione Civile, zona ${esc(al.zona)} · bollettino del ${esc(+al.emesso.slice(8, 10) + '/' + +al.emesso.slice(5, 7) + ' alle ' + al.emesso.slice(11))}</span>`);
  else if (a) righe.push(`<span class="cap">Nessuna allerta della Protezione Civile ${g.rel === 0 ? 'oggi' : 'domani'} per la zona ${esc(al.zona)}.</span>`);
  if (pr) righe.push(`<span class="${pr.livello ? 'badge l-nota' : 'cap'}">${esc(pr.testo)}</span>${pr.livello ? ' <span class="cap">previsione ogni 15 minuti' + (pr.adesso ? ' e radar della Protezione Civile' : '') + '</span>' : ''}`);
  box.innerHTML = righe.map(r => `<p>${r}</p>`).join('');
}

// ------------------------------------------------ PREFERITI
const P = { modifica: null, tolto: null, dialogo: null, menu: null, meteo: new Map() };
function vPreferiti() {
  const L = MR.preferiti.tutti();
  let h = `<div class="sech"><div><p class="cap solo-pc" style="margin:0 0 4px">${L.length} ${L.length === 1 ? 'posto' : 'posti'} · salvati in questo browser</p><h1>Preferiti</h1></div><div class="acts">${L.length ? '<button class="btn" data-dlg="link"><span class="solo-pc">Porta sul telefono</span><span class="solo-tel">Condividi</span></button><button class="btn" data-dlg="esporta">Esporta</button>' : ''}<button class="btn" data-dlg="importa">Importa</button></div></div>`;
  if (!L.length) h += `<div class="empty">${ic('i-stella', 40)}<h2>Nessun preferito</h2><p>Apri la scheda di una cima, di un rifugio o di un paese e premi <b>Aggiungi ai preferiti</b>. Li ritrovi qui e in Pianifica, con il meteo di oggi e domani.</p><div class="acts" style="justify-content:center"><a class="btn pri" href="#home">Cerca un posto</a><button class="btn" data-dlg="importa">Importa da un file</button></div></div>`;
  else {
    if (MR.preferiti.daRicordare()) h += `<div class="banner l-nota">${ic('i-info', 20)}<div style="flex:1"><b>Nessuna copia recente.</b> I preferiti vivono solo in questo browser: se cancelli i dati di navigazione spariscono.</div><button class="btn" data-dlg="esporta" style="min-height:36px;padding:4px 12px">Esporta ora</button></div>`;
    h += `<ol class="pfl">${L.map((p, i) => {
      const l = p.luogo;
      const menu = P.menu === p.id;
      return `<li class="pf" data-pid="${esc(p.id)}"><button class="mani solo-tel" data-trasc="${esc(p.id)}" aria-label="Cambia posto a ${esc(p.nome)}: trascina, oppure frecce su e giù">${SVG_MANIGLIA}</button><div class="ord"><button class="ib" data-mvp="${esc(p.id)}" data-d="-1" aria-label="Sposta su ${esc(p.nome)}" ${i === 0 ? 'disabled' : ''}>▲</button><button class="ib" data-mvp="${esc(p.id)}" data-d="1" aria-label="Sposta giù ${esc(p.nome)}" ${i === L.length - 1 ? 'disabled' : ''}>▼</button></div>
      <div class="pfn">${ic(iconaLuogo(l), 22)}<div style="flex:1">${P.modifica === p.id ? `<form data-ren="${esc(p.id)}" class="renf"><input id="rin" value="${esc(p.nome)}" maxlength="60" aria-label="Nuovo nome"><button class="btn pri" style="min-height:40px">Salva</button><button type="button" class="btn" data-canc="1" style="min-height:40px">Annulla</button></form>`
        : `<a class="nm" href="${linkScheda(l)}">${esc(p.nome)}</a>${p.nome !== l.n ? `<div class="cap">${esc(l.n)}</div>` : ''}<div class="cap">${[ok(l.q) ? `<span class="num">${mig(l.q)} m</span>` : '', esc(l.r || '')].filter(Boolean).join(' · ')}</div>`}</div></div>
      <div class="pfd" id="pfm${i}">${[0, 1].map(d => `<div class="mini"><span class="cap">${d ? 'Domani' : 'Oggi'}</span><div class="skel" style="width:48px;height:22px"></div></div>`).join('')}</div>
      <div class="pfa"><button class="btn" data-ren1="${esc(p.id)}">Rinomina</button><button class="btn" data-del="${esc(p.id)}" aria-label="Togli ${esc(p.nome)}">Togli</button></div>
      <div class="pfm solo-tel"><button class="ib3" data-menu="${esc(p.id)}" aria-haspopup="menu" aria-expanded="${menu}" aria-label="Altro per ${esc(p.nome)}">${SVG_ALTRO}</button>${menu ? `<div class="pmenu" role="menu" aria-label="${esc(p.nome)}"><button role="menuitem" data-ren1="${esc(p.id)}">Rinomina</button><button role="menuitem" data-mvp="${esc(p.id)}" data-d="-1" ${i === 0 ? 'disabled' : ''}>Sposta su</button><button role="menuitem" data-mvp="${esc(p.id)}" data-d="1" ${i === L.length - 1 ? 'disabled' : ''}>Sposta giù</button><button role="menuitem" data-cmp="${esc(p.id)}">${MR.confronto.contiene(l) ? 'Togli dal confronto' : 'Nel confronto'}</button><button role="menuitem" data-del="${esc(p.id)}">Togli</button></div>` : ''}</div></li>`;
    }).join('')}</ol>
    <p class="cap solo-pc">Oggi e domani: voto e temperature (corrette con una stazione dove c'è). I nomi che scegli valgono solo per te; sotto resta il nome originale.</p>`;
  }
  if (P.tolto) h += `<div class="toast" role="status">Tolto <b>${esc(P.tolto.nome)}</b> dai preferiti.<button data-undo="1">Annulla</button></div>`;
  if (P.dialogo) h += dialogoPreferiti();
  $('#view').innerHTML = h;
  collegaPreferiti(L);
  if (L.length) meteoPreferiti(L);
}
async function meteoPreferiti(L) {
  const vista = vistaAttuale;
  for (let i = 0; i < L.length; i++) {
    let m = P.meteo.get(L[i].id);
    if (!m || Date.now() - m.t > 30 * 60000) {
      try { m = { t: Date.now(), d: await MR.preferiti.meteoDi(L[i].luogo) }; P.meteo.set(L[i].id, m); } catch (e) { m = null; }
    }
    if (vista !== vistaAttuale) return;
    disegnaQuota();
    const el = $('#pfm' + i); if (!el) continue;
    const giorni = m && m.d.media ? m.d.media.filter(g => g.rel === 0 || g.rel === 1) : [];
    if (!giorni.length) { el.innerHTML = '<span class="cap">dati non arrivati</span>'; continue; }
    el.innerHTML = giorni.map(g => {
      const ts = Math.max(0, ...g.fasce.filter(f => !f.notte).map(f => ok(f.temporale) ? f.temporale * 100 : 0)), lts = lvTS(ts);
      const c = m.d.corretti && m.d.corretti[g.data];
      return `<div class="mini"><span class="cap">${g.rel ? 'Domani' : 'Oggi'}</span><div style="display:flex;gap:6px;align-items:center">${gl(g.simbolo || g.giornata.simbolo, 24)}<b class="num" style="font-size:20px">${su10(g.giornata.voto)}</b><span class="cap num">${n0(c && ok(c.tmax) ? c.tmax : g.tmax)}° / ${n0(c && ok(c.tmin) ? c.tmin : g.tmin)}°</span></div>${lts ? `<span class="badge l-${lts}" style="font-size:12px;padding:0 6px">${LVSYM[lts]} temporali</span>` : '<span class="cap">temporali poco probabili</span>'}</div>`;
    }).join('');
  }
}
function dialogoPreferiti() {
  const k = P.dialogo;
  let body = '', azioni = '';
  if (k === 'link') {
    const link = MR.preferiti.link(location.origin + location.pathname);
    body = `<h2>Porta i preferiti sul telefono</h2><p>Apri questo link sul telefono: aggiunge i tuoi preferiti a quelli che hai già là, senza doppioni.</p><div class="codebox" id="cbx">${esc(link)}</div><p class="cap">Il link contiene solo nomi e coordinate dei posti. Funziona quando l'interfaccia è pubblicata (GitHub Pages): l'indirizzo localhost vale solo su questo PC.</p>`;
    azioni = '<button class="btn pri" data-copy="1">Copia</button>';
  } else if (k === 'esporta') {
    body = `<h2>Esporta i preferiti</h2><p>Scarica il file e conservalo: con Importa lo ritrovi su qualsiasi browser.</p><div class="codebox" id="cbx">${esc(MR.preferiti.esporta())}</div>`;
    azioni = '<button class="btn pri" data-scarica="1">Scarica il file</button><button class="btn" data-copy="1">Copia</button>';
  } else if (k === 'importa') {
    body = `<h2>Importa i preferiti</h2><p>Scegli il file esportato (meteo-radar-preferiti.json) oppure incolla il suo testo. I posti che hai già non si duplicano.</p><input type="file" id="impf" accept=".json,application/json" style="margin-bottom:10px"><textarea id="imp" rows="5" aria-label="Testo da importare"></textarea><p class="cap" id="impm" role="status"></p>`;
    azioni = '<button class="btn pri" data-imp="1">Importa</button>';
  } else if (k === 'dalink') {
    const n = P.daLink.length;
    body = `<h2>Aggiungere ${n} ${n === 1 ? 'preferito' : 'preferiti'}?</h2><p>Questo link contiene: ${esc(P.daLink.map(x => x.nome).join(', '))}. Si aggiungono a quelli che hai già, senza doppioni.</p>`;
    azioni = '<button class="btn pri" data-unisci="1">Aggiungi</button>';
  }
  return `<div class="ovl" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-labelledby="dlgt">${body.replace('<h2>', '<h2 id="dlgt">')}<div class="acts" style="justify-content:flex-end;margin-top:14px">${azioni}<button class="btn" data-close="1">Chiudi</button></div></div></div>`;
}
let tostTimer = null;
// telefono: la maniglia a sinistra di ogni meta. Col dito si trascina su o giù; da tastiera le frecce spostano di un posto.
function collegaTrascina() {
  document.querySelectorAll('.mani[data-trasc]').forEach(m => {
    const id = m.dataset.trasc;
    m.onkeydown = e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault(); MR.preferiti.sposta(id, e.key === 'ArrowUp' ? -1 : 1); vPreferiti(); $(`.mani[data-trasc="${CSS.escape(id)}"]`)?.focus(); annuncia('Spostato');
    };
    m.onpointerdown = e => {
      const li = m.closest('.pf'), lista = [...li.parentElement.children], da = lista.indexOf(li), y0 = e.clientY;
      let a = da;
      m.setPointerCapture(e.pointerId); li.classList.add('trascina'); e.preventDefault();
      m.onpointermove = ev => {
        const dy = ev.clientY - y0; li.style.transform = `translateY(${dy}px)`;
        const centro = li.getBoundingClientRect().top + li.offsetHeight / 2;
        a = da; lista.forEach((x, j) => { if (x === li) return; const r = x.getBoundingClientRect(), mezzo = r.top + r.height / 2; if (j > da && centro > mezzo) a = Math.max(a, j); if (j < da && centro < mezzo) a = Math.min(a, j); });
      };
      m.onpointerup = m.onpointercancel = () => {
        m.onpointermove = m.onpointerup = m.onpointercancel = null; li.classList.remove('trascina'); li.style.transform = '';
        if (a !== da) { for (let k = 0; k < Math.abs(a - da); k++) MR.preferiti.sposta(id, a > da ? 1 : -1); vPreferiti(); annuncia('Spostato'); }
      };
    };
  });
}
function collegaPreferiti(L) {
  const v = $('#view');
  // chiusura della finestra: il fuoco torna al pulsante che l'aveva aperta (revisione 8/12/2026)
  const chiudiDlg = () => { const k = P.dialogo; P.dialogo = null; vPreferiti(); const t = $(`.acts [data-dlg="${k}"]`) || $('[data-dlg]'); if (t) t.focus(); else v.focus({ preventScroll: true }); };
  v.onclick = async e => {
    const b = e.target.closest('button,[data-close]');
    if (P.menu && (!b || !b.closest('.pfm'))) { const id = P.menu; P.menu = null; vPreferiti(); if (!b) { $(`[data-menu="${CSS.escape(id)}"]`)?.focus(); return; } }
    if (!b) return;
    const d = b.dataset;
    if (d.menu) { P.menu = P.menu === d.menu ? null : d.menu; vPreferiti(); (P.menu ? $('.pmenu button:not([disabled])') : $(`[data-menu="${CSS.escape(d.menu)}"]`))?.focus(); return; }
    if (b.closest('.pmenu')) P.menu = null; // una voce del menu lo chiude
    if (d.cmp) { const p = MR.preferiti.tutti().find(x => x.id === d.cmp); if (p) { MR.confronto.cambia(p.luogo); annuncia(MR.confronto.contiene(p.luogo) ? 'Aggiunto al confronto' : 'Tolto dal confronto'); } vPreferiti(); $(`[data-menu="${CSS.escape(d.cmp)}"]`)?.focus(); return; }
    if (d.close !== undefined && (e.target === b)) { chiudiDlg(); return; }
    if (d.dlg) { P.dialogo = d.dlg; vPreferiti(); $('.dlg button')?.focus(); return; }
    if (d.mvp) { MR.preferiti.sposta(d.mvp, +d.d); vPreferiti(); const t = $(`.ord [data-mvp="${CSS.escape(d.mvp)}"][data-d="${d.d}"]`); (t && t.offsetParent && !t.disabled ? t : $(`[data-menu="${CSS.escape(d.mvp)}"]`))?.focus(); annuncia('Spostato'); return; }
    if (d.ren1) { P.modifica = d.ren1; vPreferiti(); const i = $('#rin'); if (i) { i.focus(); i.select(); } return; }
    if (d.canc) { P.modifica = null; vPreferiti(); return; }
    if (d.del) {
      const all = MR.preferiti.tutti(), i = all.findIndex(x => x.id === d.del), p = all[i];
      P.tolto = { id: p.id, nome: p.nome, l: compatto(p.luogo), pos: i };
      MR.preferiti.togli(d.del); vPreferiti(); annuncia('Tolto ' + p.nome + ' dai preferiti');
      clearTimeout(tostTimer); tostTimer = setTimeout(() => { if (P.tolto && location.hash === '#preferiti') { P.tolto = null; vPreferiti(); } else P.tolto = null; }, 8000);
      return;
    }
    if (d.undo && P.tolto) {
      const t = P.tolto; P.tolto = null;
      MR.preferiti.unisci([{ id: t.id, nome: t.nome, l: t.l }]);
      const n = MR.preferiti.tutti().length; for (let k = n - 1; k > t.pos; k--) MR.preferiti.sposta(t.id, -1);
      vPreferiti(); annuncia('Ripristinato ' + t.nome); return;
    }
    if (d.copy) { try { await navigator.clipboard.writeText($('#cbx').textContent); b.textContent = 'Copiato'; } catch (err) { const r = document.createRange(); r.selectNodeContents($('#cbx')); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = 'Selezionato: premi Ctrl+C'; } return; }
    if (d.scarica) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([MR.preferiti.esporta()], { type: 'application/json' })); a.download = 'meteo-radar-preferiti.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); b.textContent = 'Scaricato'; return; }
    if (d.imp) {
      const m = $('#impm');
      try { const n = MR.preferiti.importa($('#imp').value); m.textContent = n ? `Aggiunti ${n} posti.` : 'Nessun posto nuovo: li avevi già tutti.'; setTimeout(() => { if (P.dialogo === 'importa') chiudiDlg(); }, 1200); }
      catch (err) { m.textContent = 'Il testo non è un file di preferiti di Meteo-Radar.'; }
      return;
    }
    if (d.unisci) { const n = MR.preferiti.unisci(P.daLink); P.daLink = null; P.dialogo = null; history.replaceState(null, '', '#preferiti'); vPreferiti(); annuncia(`Aggiunti ${n} posti`); }
  };
  // menu «⋯» da tastiera: frecce tra le voci, Esc chiude e torna al pulsante
  if (P.menu && !P.dialogo) document.onkeydown = e => {
    if (!P.menu) return;
    const voci = [...document.querySelectorAll('.pmenu button:not([disabled])')], i = voci.indexOf(document.activeElement);
    if (e.key === 'Escape') { const id = P.menu; P.menu = null; vPreferiti(); $(`[data-menu="${CSS.escape(id)}"]`)?.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); voci[(i + (e.key === 'ArrowDown' ? 1 : voci.length - 1)) % voci.length]?.focus(); }
  };
  collegaTrascina();
  const f = $('form[data-ren]');
  if (f) {
    f.onsubmit = e => { e.preventDefault(); MR.preferiti.rinomina(f.dataset.ren, $('#rin').value); P.modifica = null; vPreferiti(); };
    f.onkeydown = e => { if (e.key === 'Escape') { P.modifica = null; vPreferiti(); } };
  }
  const fi = $('#impf');
  if (fi) fi.onchange = async () => { const file = fi.files[0]; if (file) $('#imp').value = await file.text(); };
  if (P.dialogo) document.onkeydown = e => {
    if (!P.dialogo) return;
    if (e.key === 'Escape') { chiudiDlg(); return; }
    if (e.key === 'Tab') { // il fuoco resta nella finestra
      const f = [...document.querySelectorAll('.dlg button,.dlg input,.dlg textarea')].filter(x => !x.disabled), a = f[0], z = f[f.length - 1];
      if (!f.length) return;
      if (!e.target.closest('.dlg')) { e.preventDefault(); a.focus(); }
      else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  };
  else if (!P.menu) document.onkeydown = null;
}

// ------------------------------------------------ CONFRONTO
const C = { aggiungi: false };
async function vConfronto() {
  const posti = MR.confronto.luoghi(), vista = vistaAttuale;
  const testa = `<div class="sech"><div><p class="cap solo-pc" style="margin:0 0 4px">${posti.length} ${posti.length === 1 ? 'meta' : 'mete'} su ${MR.confronto.MAX} · oggi e 7 giorni</p><h1>Confronto mete</h1></div></div>`; // scritta «vista leggera, aggiornata alle…» tolta il 13/12/2026
  if (posti.length < 2) {
    $('#view').innerHTML = testa + `<div class="empty">${ic('i-conf', 40)}<h2>${posti.length ? 'Aggiungi almeno un\'altra meta' : 'Nessuna meta da confrontare'}</h2><p>${posti.length ? `Hai già <b>${esc(posti[0].n)}</b>. ` : ''}Premi <b>Aggiungi meta</b> qui sotto, oppure premi <b>Confronta</b> nella sua scheda. Si confrontano fino a ${MR.confronto.MAX} mete.</p>${cercaAggiungi()}</div>`;
    collegaConfronto(); return;
  }
  $('#view').innerHTML = testa + `<div class="loadline"><span class="spin"></span>Scarico la vista leggera di ${posti.length} mete (circa 4,5 chiamate ciascuna, 8 per i posti esposti)…</div>`;
  let t, extra;
  try {
    t = await MR.confronto.tabella();
    extra = await MR.meteo.perPunti(t.posti, null, { vento: true }); // già in memoria: nessuna chiamata in più
  } catch (e) {
    if (vista !== vistaAttuale) return;
    $('#view').innerHTML = testa + `<div class="err" role="alert"><h2>Dati non arrivati</h2><p>${esc(e.message || e)}</p><button class="btn pri" onclick="location.reload()">Riprova</button></div>`; return;
  }
  if (vista !== vistaAttuale) return;
  disegnaQuota();
  const P2 = t.posti, D = t.giorni;
  const temporali = (l, data) => { const m = extra.get(l), g = m && m.r.giorni.find(x => x.data === data); return g ? Math.max(0, ...g.fasce.filter(f => !f.notte).map(f => ok(f.temporale) ? f.temporale * 100 : 0)) : null; };
  const vinti = P2.map((_, j) => D.filter(g => g.celle[j] && g.celle[j].migliore).length);
  const top = Math.max(...vinti), jb = vinti.indexOf(top);
  const pari = vinti.filter(v => v === top).length > 1;
  let h = testa;
  if (t.errori.length) h += `<div class="banner l-nota">${ic('i-info', 20)}<div>${esc(t.errori[0])}</div></div>`;
  h += top > 0 ? `<p class="verdict">${pari ? 'Più mete hanno' : `<b>${esc(P2[jb].n)}</b> ha`} il voto più alto in <b>${top} ${top === 1 ? 'giorno' : 'giorni'} su ${D.length}</b>.<span class="cap solo-pc"> Il riquadro scuro segna la meta migliore di ogni giorno (anche più di una, se hanno lo stesso voto); se sono tutte pari non si segna nessuna. La decisione resta tua.</span><span class="cap solo-tel"> Il riquadro scuro segna la meta migliore del giorno.</span></p>` : '';
  if (telefono()) { $('#view').innerHTML = h + tabellaConfrontoTel(P2, D, temporali); collegaConfronto(P2); return; }
  h += `<div id="caddbar" class="caddbar">${C.aggiungi ? cercaAggiungi() : ''}</div><div class="cmpw"><table class="cmp"><thead><tr><th class="dcol">Giorno</th>${P2.map((l, j) => `<th><div class="mh">${ic(iconaLuogo(l), 20)}<div><div class="nm">${esc(l.n)}</div><div class="cap">${[ok(l.q) ? `<span class="num">${mig(l.q)} m</span>` : '', esc(l.r || '')].filter(Boolean).join(' · ')}</div></div><button class="x" data-rm="${j}" aria-label="Togli ${esc(l.n)} dal confronto">×</button></div><a class="cap" href="${linkScheda(l)}">Apri la scheda completa</a></th>`).join('')}
  ${P2.length < MR.confronto.MAX ? `<th class="addc"><button class="btn" data-addopen="1" aria-expanded="${!!C.aggiungi}" aria-controls="caddbar">+ Aggiungi meta</button></th>` : ''}</tr></thead><tbody>
  ${D.map(g => `<tr class="${g.rel === 3 ? 'sepd' : ''}"><th class="dcol"><b>${g.rel === 0 ? 'Oggi' : g.rel === 1 ? 'Domani' : maiusc(giornoBreve(g.data))}</b><div class="cap">${g.rel <= 2 ? 'ora per ora' : 'giornaliero'}</div></th>${g.celle.map((c, j) => {
    if (!c) return '<td><span class="cap">dati non arrivati</span></td>';
    const ts = temporali(P2[j], g.data), lts = lvTS(ts), lv = lvV(c.vento);
    return `<td class="${c.migliore ? 'bestd' : ''}"><div class="cc">${gl(c.simbolo, 30)}<div><div class="num" style="display:flex;gap:6px;align-items:center"><b style="font-size:22px">${su10(c.voto)}</b></div>${c.motivi && c.motivi.length ? `<div class="cap motivi">${motiviVoto(c.motivi, 2)}</div>` : ''}<div class="num cap">${n0(c.tmax)}° / ${n0(c.tmin)}°${ok(c.prob) ? ' · pioggia ' + n0(c.prob) + '%' : ''}</div></div></div>
    <div class="ccm">${lts ? `<span class="badge l-${lts}">${LVSYM[lts]} temporali ${lts === 'all' ? 'molto probabili' : lts === 'att' ? 'probabili' : 'possibili'}</span>` : '<span class="cap">temporali poco probabili</span>'}${ok(c.vento) ? `<span class="w cap">${freccia(c.dir, 12)}${lv ? `<span class="lv l-${lv}">${LVSYM[lv] === '○' ? '' : LVSYM[lv]}${n0(c.vento)}</span>` : n0(c.vento)} km/h ${dirS(c.dir)}${c.ventoInQuota ? ' in quota' : ''}</span>` : ''}</div>${c.migliore ? '<div class="bl">migliore</div>' : ''}</td>`;
  }).join('')}${P2.length < MR.confronto.MAX ? '<td class="addc"></td>' : ''}</tr>`).join('')}</tbody></table></div>
  <div class="legend"><span>${LEGENDA_VOTO}</span><span>Temperature massima / minima alla quota della meta</span><span>Pioggia: probabilità di almeno 1 mm</span><span>Vento: il più forte tra le 8 e le 20, km/h, con la provenienza</span></div>
  <div class="note">Il confronto usa la vista leggera (circa 4,5 chiamate per meta, vento compreso; 8 per i posti esposti), valida un'ora. La scheda completa di una meta si scarica solo quando la apri.</div>
  <p class="cap" style="margin-top:18px">Fonti: dati meteo Open-Meteo.com (CC BY 4.0), media dei modelli per la vista d'insieme.</p>`;
  $('#view').innerHTML = h;
  collegaConfronto(P2);
}
// Confronto sul telefono (14/12/2026, mockup approvato da Luca): tabella compatta con voto, temperature e pioggia;
// la scritta «temporali» compare solo quando sono possibili o più (scelta di Luca: in montagna conta). Vento solo nella scheda.
// Ogni cella apre la scheda della meta. Niente legenda e nota in fondo; «Aggiungi meta» sotto la tabella.
function tabellaConfrontoTel(P2, D, temporali) {
  const nomeG = g => g.rel === 0 ? 'Oggi' : g.rel === 1 ? 'Domani' : maiusc(giornoBreve(g.data));
  const parolaTS = { nota: 'possibili', att: 'probabili', all: 'molto probabili' };
  return `<div class="cmpw"><table class="cmp cmpm"><thead><tr><th class="dcol">Giorno</th>${P2.map((l, j) => `<th><div class="mht"><a href="${linkScheda(l)}">${esc(l.n)}</a><button class="x" data-rm="${j}" aria-label="Togli ${esc(l.n)} dal confronto">×</button></div></th>`).join('')}</tr></thead><tbody>
  ${D.map(g => `<tr class="${g.rel === 3 ? 'sepd' : ''}"><th class="dcol" scope="row">${nomeG(g)}</th>${g.celle.map((c, j) => {
    if (!c) return '<td><span class="cap cml">dati non arrivati</span></td>';
    const lts = lvTS(temporali(P2[j], g.data)), piog = ok(c.prob) ? n0(c.prob) + '%' : '';
    const etichetta = `${P2[j].n}, ${nomeG(g)}: voto ${c.voto} su 10, massima ${n0(c.tmax)}°, minima ${n0(c.tmin)}°${piog ? ', pioggia ' + piog : ''}${lts ? ', temporali ' + parolaTS[lts] : ''}${c.migliore ? ', migliore del giorno' : ''}. Apri la scheda`;
    return `<td class="${c.migliore ? 'bestd' : ''}"><a class="cml" href="${linkScheda(P2[j])}" aria-label="${esc(etichetta)}"><b class="num">${su10(c.voto)}</b><span class="num cap">${n0(c.tmax)}°/${n0(c.tmin)}°${piog ? ' · ' + piog : ''}</span>${lts ? `<span class="badge l-${lts}">${LVSYM[lts]} temporali</span>` : ''}</a></td>`;
  }).join('')}</tr>`).join('')}</tbody></table></div>
  ${P2.length < MR.confronto.MAX ? `<div class="cmpagg">${cercaAggiungi()}</div>` : ''}
  <p class="cap" style="margin-top:18px">Fonti: dati meteo Open-Meteo.com (CC BY 4.0), media dei modelli per la vista d'insieme.</p>`;
}
function cercaAggiungi() {
  return C.aggiungi ? `<div class="search" style="max-width:420px;text-align:left">${ic('i-cerca', 18)}<input id="cq" type="search" placeholder="Cerca una meta" aria-label="Cerca una meta da aggiungere" autocomplete="off" style="font-size:16px;min-height:44px;padding:9px 12px 9px 40px"><div class="drop" id="cdrop" role="group" aria-label="Risultati: premi uno per aggiungerlo"></div></div>`
    : `<button class="btn" data-addopen="1">+ Aggiungi meta</button>`;
}
function collegaConfronto(P2) {
  const v = $('#view');
  v.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.addopen) { C.aggiungi = true; const bar = $('#caddbar'); if (bar) { bar.innerHTML = cercaAggiungi(); b.setAttribute('aria-expanded', 'true'); } else { b.parentElement.innerHTML = cercaAggiungi(); } collegaCercaConfronto(); $('#cq').focus(); return; }
    if (b.dataset.rm !== undefined && P2) { MR.confronto.cambia(P2[+b.dataset.rm]); annuncia('Tolto ' + P2[+b.dataset.rm].n); vConfronto(); return; }
    if (b.dataset.cadd !== undefined) { const x = C.ris[+b.dataset.cadd]; if (x) { MR.confronto.cambia(x.l); annuncia('Aggiunto ' + x.l.n); C.aggiungi = false; vConfronto(); } }
  };
  if (C.aggiungi) collegaCercaConfronto();
}
function collegaCercaConfronto() {
  const q = $('#cq'), drop = $('#cdrop'); if (!q) return;
  let timer = null, ultima = '';
  q.oninput = () => {
    const t = q.value; ultima = t; clearTimeout(timer);
    if (t.trim().length < 2) { drop.classList.remove('on'); return; }
    timer = setTimeout(async () => {
      const lista = await MR.ricerca.cerca(t); if (ultima !== t) return;
      C.ris = lista.slice(0, 8);
      drop.innerHTML = C.ris.length ? C.ris.map((x, i) => `<button data-cadd="${i}">${ic(iconaLuogo(x.l, x.tipo), 18)}<span><b>${esc(x.l.n)}</b><br><span class="cap">${[ok(x.l.q) ? mig(x.l.q) + ' m' : '', esc(x.dove || x.l.r || '')].filter(Boolean).join(' · ')}</span></span><span class="cap">aggiungi</span></button>`).join('') : `<div class="msg">Nessun posto trovato.</div>`;
      drop.classList.add('on');
    }, 250);
  };
  q.onkeydown = e => { if (e.key === 'Escape') { C.aggiungi = false; vConfronto(); } if (e.key === 'Enter') { e.preventDefault(); drop.querySelector('[data-cadd]')?.click(); } };
}

// ------------------------------------------------ MAPPA
const M = { rel: 0, fascia: -1, per: 'voto', sel: null, ordine: 0, forme: null };
const RAMP = ['#e2edf1', '#b9d3de', '#7fadc2', '#3f7f9c', '#1d5d78'];
const SCALE = {
  voto: ['Voto bel tempo', '1–10', ['1–2', '3–4', '5–6', '7–8', '9–10'], v => Math.min(4, Math.max(0, Math.floor((v - 1) / 2)))],
  temperatura: ['Temperatura', '°C', ['< 0', '0–9', '10–19', '20–29', '≥ 30'], v => v < 0 ? 0 : v < 10 ? 1 : v < 20 ? 2 : v < 30 ? 3 : 4],
  pioggia: ['Pioggia', '%', ['< 10', '10–29', '30–49', '50–69', '≥ 70'], v => v < 10 ? 0 : v < 30 ? 1 : v < 50 ? 2 : v < 70 ? 3 : 4],
  pioggiaMm: ['Pioggia caduta', 'mm', ['0', '< 3', '3–7', '8–14', '≥ 15'], v => v < 0.5 ? 0 : v < 3 ? 1 : v < 8 ? 2 : v < 15 ? 3 : 4],
};
const FASCE_M = [[-1, 'Giornata 8–20'], [0, 'Notte'], [1, 'Mattina'], [2, 'Pomeriggio'], [3, 'Sera']];
function formeRegioni() {
  if (M.forme) return M.forme;
  const fc = MR.regioni.IT.features, nomi = new Set(MR.luoghiDati.regioniInquadratura('IT'));
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  const k = Math.cos(42 * Math.PI / 180);
  fc.forEach(f => { if (!nomi.has(f.properties.nome)) return; const g = f.geometry, pol = g.type === 'Polygon' ? [g.coordinates] : g.coordinates; pol.forEach(p => p[0].forEach(([lo, la]) => { x0 = Math.min(x0, lo * k); x1 = Math.max(x1, lo * k); y0 = Math.min(y0, la); y1 = Math.max(y1, la); })); });
  const W = 600, s = W / (x1 - x0), H = Math.round((y1 - y0) * s);
  const X = lo => ((lo * k - x0) * s).toFixed(1), Y = la => ((y1 - la) * s).toFixed(1);
  const r = fc.filter(f => nomi.has(f.properties.nome)).map(f => {
    const g = f.geometry, pol = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    let d = '', best = null, area = 0;
    pol.forEach(p => {
      const an = p[0]; if (an.length < 4) return;
      let a = 0, cx = 0, cy = 0;
      for (let i = 0, j = an.length - 1; i < an.length; j = i++) { const c = an[j][0] * an[i][1] - an[i][0] * an[j][1]; a += c; cx += (an[j][0] + an[i][0]) * c; cy += (an[j][1] + an[i][1]) * c; }
      if (Math.abs(a) > area) { area = Math.abs(a); best = [cx / (3 * a), cy / (3 * a)]; }
      const passo = an.length > 400 ? 3 : 1; // alleggerisce i contorni lunghi
      d += 'M' + an.filter((_, i) => i % passo === 0).map(([lo, la]) => X(lo) + ' ' + Y(la)).join('L') + 'Z';
    });
    return { n: f.properties.nome, d, x: +X(best[0]), y: +Y(best[1]), c: f.properties.capoluogo };
  });
  // piccoli aggiustamenti per regioni strette: il cerchio non deve uscire troppo
  M.forme = { w: W, h: H, r };
  return M.forme;
}
async function vMappa() {
  const vista = vistaAttuale, F = formeRegioni(), tel = telefono();
  // telefono (14/12/2026, scelta di Luca): niente fascia «Notte», «Giornata» senza orario; il PC resta com'era
  if (tel && M.fascia === 0) M.fascia = -1;
  const fasceVis = tel ? FASCE_M.filter(([f]) => f !== 0).map(([f, t]) => [f, f < 0 ? 'Giornata' : t]) : FASCE_M;
  if (!tel) chiudiPannello(false);
  const passato = M.rel < 0, perEff = M.per === 'pioggia' && passato ? 'pioggiaMm' : M.per;
  if (M.rel > MR.scheda.ULTIMO_DETTAGLIATO || passato) M.fascia = M.rel > MR.scheda.ULTIMO_DETTAGLIATO ? -1 : M.fascia;
  const giorni = MR.luoghiDati.giorniDisponibili().filter(g => g.rel >= -1 && g.rel <= 7);
  const chips = (giorni.length ? giorni : [{ rel: 0, etichetta: 'Oggi' }]).map(g => `<button class="mchip" data-mg="${g.rel}" aria-pressed="${g.rel === M.rel}">${esc(g.etichetta)}</button>`).join('');
  const testa = `<div class="sech" style="margin-bottom:6px"><div><p class="cap" style="margin:0 0 4px">Italia · ${F.r.length} regioni · valori del capoluogo</p><h1>Dove farà più bello</h1></div></div>
  <div class="mctl"><div class="days mdays" role="group" aria-label="Giorno">${chips}</div>
  <div style="display:flex;flex-wrap:wrap;gap:8px"><span class="seg" role="group" aria-label="Fascia">${fasceVis.map(([f, t]) => `<button data-mf="${f}" aria-pressed="${f === M.fascia}" ${M.rel > MR.scheda.ULTIMO_DETTAGLIATO && f >= 0 ? 'disabled title="fasce solo fino a dopodomani"' : ''}>${t}</button>`).join('')}</span>
  <span class="seg" role="group" aria-label="Valore">${['voto', 'temperatura', 'pioggia'].map(k => `<button data-mv="${k}" aria-pressed="${k === M.per}">${SCALE[k][0].split(' ')[0]}</button>`).join('')}</span></div></div>`;
  if (!$('#mapw')) $('#view').innerHTML = testa + `<div class="loadline"><span class="spin"></span>Scarico i ${F.r.length} capoluoghi (vista leggera, circa 3,5 chiamate ciascuno, valida un'ora)…</div>`;
  let cl, val;
  try {
    cl = await MR.luoghiDati.classificaPaese('IT', M.rel, M.fascia, t => annuncia(t));
    val = await MR.luoghiDati.valoriRegioni('IT', M.rel, M.fascia, M.per);
  } catch (e) {
    if (vista !== vistaAttuale) return;
    $('#view').innerHTML = testa + `<div class="err" role="alert"><h2>Dati non arrivati</h2><p>${esc(e.message || e)}</p><button class="btn pri" onclick="location.reload()">Riprova</button></div>`; return;
  }
  if (vista !== vistaAttuale) return;
  disegnaQuota();
  if (!giorni.length && MR.luoghiDati.giorniDisponibili().length) return vMappa(); // ora i giorni si conoscono
  const sc = SCALE[perEff];
  const perReg = {}; cl.forEach(x => { perReg[x.regione] = x; });
  if (!M.sel || !perReg[M.sel]) M.sel = cl.length ? cl[0].regione : F.r[0].n;
  const sel = perReg[M.sel];
  const fmt = v => !ok(v) ? '–' : M.per === 'temperatura' ? n0(v) : M.per === 'pioggia' && passato ? n1(v) : n0(v);
  const cr = tel ? 21 : 14, cf = tel ? 19 : 13;
  M.ult = { perReg, passato };
  const svg = `<svg viewBox="-20 -20 ${F.w + 40} ${F.h + 40}" role="group" aria-label="Mappa delle regioni italiane colorata per ${sc[0].toLowerCase()}">${F.r.map(r => { const v = val[r.n]; return `<path class="rg ${r.n === M.sel ? 'sel' : ''}" data-reg="${esc(r.n)}" d="${r.d}" fill="${ok(v) ? RAMP[sc[3](v)] : 'var(--mr-sunken)'}" tabindex="0" role="button" aria-pressed="${r.n === M.sel}" aria-label="${esc(r.n)}: ${sc[0]} ${fmt(v)} ${sc[1]}"/>`; }).join('')}
  ${F.r.map(r => { const v = val[r.n], b = ok(v) ? sc[3](v) : 0; return `<g pointer-events="none"><circle cx="${r.x}" cy="${r.y}" r="${cr}" fill="var(--mr-surface)" stroke="${b >= 3 ? 'var(--mr-surface)' : 'var(--mr-ink-3)'}" stroke-width="1"/><text x="${r.x}" y="${r.y + cf * .35}" text-anchor="middle" font-size="${cf}" font-weight="700" fill="var(--mr-ink)">${fmt(v)}</text></g>`; }).join('')}</svg>`;
  let h = testa + `<div class="mapgrid"><figure class="mapfig"><div class="mapw" id="mapw">${svg}<div class="tip" id="mtip"></div></div>
  <figcaption class="mleg"><span class="cap">${sc[0]} (${sc[1]})${M.per === 'pioggia' && !passato ? ': probabilità che piova' : ''}</span><span class="ramp">${RAMP.map((c, i) => `<span><i style="background:${c}"></i>${sc[2][i]}</span>`).join('')}</span><span class="cap">Il numero nel cerchio è il valore: il colore lo ripete, non lo sostituisce.</span></figcaption></figure>
  <aside>${tel ? '' : `<section class="regp"><div class="sech" style="margin-bottom:6px"><h2 style="margin:0">${esc(M.sel)}</h2>${sel ? `<span class="cap">capoluogo ${esc(sel.luogo.n)}</span>` : ''}</div>
  ${riepilogoRegione(sel, passato)}
  ${ordinaLuoghi()}
  <div id="mLuoghi">${attesaLuoghi()}</div></section>`}
  <section style="margin-top:${tel ? 4 : 24}px"><h2>Classifica</h2><p class="cap" style="margin:-6px 0 8px">Voto del capoluogo; a parità vince la temperatura.</p><ol class="rank">${cl.slice(0, 8).map((x, i) => `<li><button data-reg="${esc(x.regione)}" class="rkb ${x.regione === M.sel ? 'on' : ''}"><span class="cap num">${i + 1}</span><span class="rn">${esc(x.regione)}</span><b class="num">${su10(x.v.s.voto)}</b></button></li>`).join('')}</ol></section></aside></div>
  <p class="cap" style="margin-top:18px">Fonti: dati meteo Open-Meteo.com (CC BY 4.0), vista leggera con 7 modelli · confini regionali ISTAT.</p>`;
  const sx = $('.mdays') ? $('.mdays').scrollLeft : 0;
  $('#view').innerHTML = h;
  if ($('.mdays')) $('.mdays').scrollLeft = sx;
  // scritta «vista d'insieme, aggiornata alle…» tolta il 13/12/2026 (mockup approvato da Luca)
  collegaMappa();
  if (!tel) luoghiRegione();
  else if ($('#msheet')) apriPannello(M.sel); // ridisegno col pannello aperto (es. telefono girato): resta aperto e si aggiorna
}
function riepilogoRegione(sel, passato) {
  const vs = sel && sel.v;
  return vs ? `<div class="kvrow"><div class="kv"><span class="cap">Voto</span><b class="num">${su10(vs.s.voto)}</b>${vs.s.motivi ? `<span class="cap motivi">${motiviVoto(vs.s.motivi, 2)}</span>` : ''}</div><div class="kv"><span class="cap">${M.fascia < 0 || M.rel > 2 ? 'Massima' : 'Media'}</span><b class="num">${n0(vs.temp)}°</b></div><div class="kv"><span class="cap">Pioggia</span><b class="num">${passato ? n1(vs.s.mm) + ' mm' : ok(vs.s.prob) ? n0(vs.s.prob) + '%' : n1(vs.s.mm) + ' mm'}</b></div></div>` : '<p class="cap">Dati del capoluogo non arrivati.</p>';
}
const ordinaLuoghi = () => `<div class="seg" role="group" aria-label="Ordina" style="margin:12px 0 4px"><button data-mo="0" aria-pressed="${!M.ordine}">Per importanza</button><button data-mo="1" aria-pressed="${!!M.ordine}">Dal voto più alto</button></div>`;
const attesaLuoghi = () => '<div class="loadline" style="padding:10px 0"><span class="spin"></span>Luoghi della regione…</div>';

// Mappa sul telefono (14/12/2026, mockup approvato da Luca): un tocco su una regione o sulla classifica apre un pannello dal basso
// con i suoi posti. Sta sopra la barra in basso, che resta usabile (scelta di Luca). Si chiude con ×, con Esc, toccando fuori
// o trascinandolo in giù; il fuoco resta dentro finché è aperto e poi torna dove era. È agganciato a <body> perché dentro
// la pagina un elemento «fisso» seguirebbe il contenuto e non lo schermo.
function segnaSelezione() {
  document.querySelectorAll('#view path.rg').forEach(p => { const on = p.dataset.reg === M.sel; p.classList.toggle('sel', on); p.setAttribute('aria-pressed', on); });
  document.querySelectorAll('#view .rkb').forEach(b => b.classList.toggle('on', b.dataset.reg === M.sel));
}
function apriPannello(reg, da) {
  M.sel = reg; segnaSelezione();
  const ult = M.ult || {}, sel = ult.perReg && ult.perReg[reg];
  let o = $('#msheet'); const nuovo = !o;
  if (nuovo) {
    M.daDove = da || null;
    o = document.createElement('div'); o.id = 'msheet'; o.className = 'msh-ovl entra';
    document.body.appendChild(o);
    document.documentElement.classList.add('msh-aperto');
    document.addEventListener('keydown', tastiPannello, true);
  }
  const nav = $('.tabbar');
  o.style.setProperty('--navh', (nav && nav.offsetParent ? Math.round(nav.getBoundingClientRect().height) : 0) + 'px');
  o.innerHTML = `<div class="msh" role="dialog" aria-modal="true" aria-labelledby="mshT" tabindex="-1">
  <div class="msh-grip"><div class="msh-t"><div><h2 id="mshT">${esc(reg)}</h2>${sel ? `<span class="cap">capoluogo ${esc(sel.luogo.n)}</span>` : ''}</div><button class="x" data-mchiudi="1" aria-label="Chiudi i posti di ${esc(reg)}">×</button></div></div>
  <div class="msh-corpo">${riepilogoRegione(sel, ult.passato)}${ordinaLuoghi()}<div id="mLuoghi">${attesaLuoghi()}</div></div></div>`;
  collegaPannello(o);
  if (nuovo) requestAnimationFrame(() => requestAnimationFrame(() => o.classList.remove('entra')));
  o.querySelector('[data-mchiudi]').focus({ preventScroll: true });
  luoghiRegione();
}
function chiudiPannello(fuoco) {
  const o = $('#msheet'); if (!o) return;
  o.remove(); document.documentElement.classList.remove('msh-aperto');
  document.removeEventListener('keydown', tastiPannello, true);
  if (fuoco) { const t = M.daDove && document.contains(M.daDove) ? M.daDove : document.querySelector(`#view [data-reg="${CSS.escape(M.sel || '')}"]`); if (t) t.focus({ preventScroll: true }); }
  M.daDove = null;
}
function tastiPannello(e) {
  const o = $('#msheet'); if (!o) return;
  if (e.key === 'Escape') { e.preventDefault(); chiudiPannello(true); return; }
  if (e.key !== 'Tab') return;
  const f = [...o.querySelectorAll('button,a[href]')].filter(x => !x.disabled && x.offsetParent), a = f[0], z = f[f.length - 1];
  if (!a) return;
  if (!o.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
  else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
  else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
}
function collegaPannello(o) {
  o.onclick = e => {
    if (e.target === o) { chiudiPannello(true); return; } // tocco fuori dal pannello
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mchiudi) chiudiPannello(true);
    else if (b.dataset.mo !== undefined) { M.ordine = +b.dataset.mo; o.querySelectorAll('[data-mo]').forEach(x => x.setAttribute('aria-pressed', x.dataset.mo === b.dataset.mo)); luoghiRegione(); }
  };
  // trascinare in giù la parte alta del pannello lo chiude (oltre 80 px), altrimenti torna su
  const g = o.querySelector('.msh-grip'), sh = o.querySelector('.msh');
  let y0 = null, dy = 0;
  g.onpointerdown = e => { if (e.target.closest('button')) return; y0 = e.clientY; dy = 0; sh.style.transition = 'none'; g.setPointerCapture(e.pointerId); };
  g.onpointermove = e => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); sh.style.transform = `translateY(${dy}px)`; };
  g.onpointerup = g.onpointercancel = () => { if (y0 === null) return; y0 = null; sh.style.transition = ''; if (dy > 80) chiudiPannello(true); else sh.style.transform = ''; };
}
async function luoghiRegione() {
  const vista = vistaAttuale, reg = M.sel, el = () => $('#mLuoghi');
  // i primi 10 per importanza: abbastanza per scegliere, senza consumare la quota
  const quali = MR.luoghiDati.luoghiRegione('IT', reg).slice(0, 10);
  let lista;
  try { lista = await MR.luoghiDati.classificaRegione('IT', reg, M.rel, M.fascia, quali); } catch (e) { if (el()) el().innerHTML = `<p class="cap">${esc(e.message || e)}</p>`; return; }
  if (vista !== vistaAttuale || reg !== M.sel || !el()) return;
  disegnaQuota();
  const conV = new Map(lista.map(x => [x.luogo, x.v]));
  let righe = quali.map(l => ({ l, v: conV.get(l) }));
  if (M.ordine) righe.sort((a, b) => ((b.v && b.v.s.voto) || 0) - ((a.v && a.v.s.voto) || 0));
  el().innerHTML = righe.map(({ l, v }) => `<a class="rec" href="${linkScheda(l)}" style="grid-template-columns:28px minmax(0,1fr) auto">${ic(iconaLuogo(l), 20)}<div><div class="nm" style="font-weight:600">${esc(l.n)}</div><div class="cap">${esc(MR.luoghiDati.TIPI[l.t] || '')}${ok(l.q) ? ' · ' + mig(l.q) + ' m' : ''}</div></div><span class="num" style="display:flex;gap:8px;align-items:center">${v ? `${gl(v.s.simbolo, 22, M.fascia === 0)}<b>${su10(v.s.voto)}</b>` : '<span class="cap">–</span>'}</span></a>`).join('') || '<p class="cap">Nessun luogo in elenco per questa regione.</p>';
}
function collegaMappa() {
  const v = $('#view');
  v.onclick = e => {
    const b = e.target.closest('button,path.rg'); if (!b) return;
    const d = b.dataset;
    if (d.mg !== undefined) { M.rel = +d.mg; if (M.rel > MR.scheda.ULTIMO_DETTAGLIATO) M.fascia = -1; vMappa(); }
    else if (d.mf !== undefined) { M.fascia = +d.mf; vMappa(); }
    else if (d.mv) { M.per = d.mv; vMappa(); }
    else if (d.mo !== undefined) { M.ordine = +d.mo; v.querySelectorAll('[data-mo]').forEach(x => x.setAttribute('aria-pressed', x.dataset.mo === d.mo)); luoghiRegione(); }
    else if (d.reg) { if (telefono()) apriPannello(d.reg, b); else { M.sel = d.reg; vMappa(); } }
  };
  v.onkeydown = e => { const p = e.target.closest && e.target.closest('path.rg'); if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (telefono()) apriPannello(p.dataset.reg, p); else { M.sel = p.dataset.reg; vMappa(); } } };
  const w = $('#mapw');
  if (w) {
    w.onmousemove = e => {
      const p = e.target.closest && e.target.closest('path.rg'), t = $('#mtip'); if (!t) return;
      if (telefono()) { t.style.display = 'none'; return; } // sul telefono i dati della regione stanno nel pannello dal basso
      if (!p) { t.style.display = 'none'; return; }
      const r = MR.luoghiDati.valore(MR.luoghiDati.capoluoghi('IT').find(c => c.r === p.dataset.reg), M.rel, M.fascia), wr = w.getBoundingClientRect();
      t.innerHTML = `<b>${esc(p.dataset.reg)}</b>${r ? `<dl><dt>Voto</dt><dd>${r.s.voto}/10</dd><dt>Temperatura</dt><dd>${n0(r.temp)}°</dd><dt>Pioggia</dt><dd>${M.rel < 0 ? n1(r.s.mm) + ' mm' : ok(r.s.prob) ? n0(r.s.prob) + '%' : n1(r.s.mm) + ' mm'}</dd><dt>Cielo</dt><dd>${esc(nomeSimbolo(r.s.simbolo))}</dd></dl>` : '<br>dati non arrivati'}`;
      t.style.display = 'block'; let x = e.clientX - wr.left + 14; if (x + 200 > wr.width) x = e.clientX - wr.left - 214; t.style.left = Math.max(0, x) + 'px'; t.style.top = Math.max(0, e.clientY - wr.top - 30) + 'px';
    };
    w.onmouseleave = () => { const t = $('#mtip'); if (t) t.style.display = 'none'; };
  }
}

// ------------------------------------------------ router
let vistaAttuale = 0;
function instrada() {
  vistaAttuale++;
  chiudiPannello(false); // il pannello dal basso della Mappa non segue nelle altre pagine
  const h = location.hash.replace(/^#/, '') || 'home';
  const [vista, codice] = h.split('/');
  disegnaNav(vista === 'scheda' ? 'home' : vista);
  document.onkeydown = null;
  if (vista !== 'radar' && window.MRradar) window.MRradar.chiudi();
  if (vista === 'scheda' && codice) vScheda(codice);
  else if (vista.startsWith('preferiti=')) { P.daLink = MR.preferiti.daLink(location.hash); P.dialogo = P.daLink.length ? 'dalink' : null; disegnaNav('preferiti'); vPreferiti(); }
  else if (vista === 'preferiti') vPreferiti();
  else if (vista === 'confronto') vConfronto();
  else if (vista === 'mappa') vMappa();
  else if (vista === 'radar' && window.MRradar) window.MRradar.apri($('#view'));
  else vHome();
  if (vista !== 'scheda') window.scrollTo(0, 0);
  disegnaQuota();
  // accessibilità (7/12/2026): titolo della scheda del browser e fuoco sul contenuto dopo un cambio di vista
  const nomi = { home: 'Pianifica', mappa: 'Mappa', radar: 'Radar', confronto: 'Confronto', preferiti: 'Preferiti' };
  const nome = vista === 'scheda' ? (S.l ? S.l.n : 'Scheda') : nomi[vista.split('=')[0]] || 'Pianifica';
  document.title = nome + ' · Meteo-Radar';
  if (instrada.giaAvviata) { const v = $('#view'); if (v) v.focus({ preventScroll: true }); annuncia(nome); }
  instrada.giaAvviata = true;
}
let ridisegno = null;
let eraTelefono = telefono();
let navigatoDentro = false;
window.addEventListener('hashchange', () => { navigatoDentro = true; });
window.addEventListener('resize', () => { clearTimeout(ridisegno); ridisegno = setTimeout(() => { const tel = telefono(), cambiato = tel !== eraTelefono; eraTelefono = tel; if (cambiato && (location.hash === '' || location.hash === '#' || location.hash === '#home')) vHome(); if (cambiato && location.hash.startsWith('#scheda')) disegnaScheda(); if (location.hash === '#mappa' && $('#mapw')) vMappa(); if (cambiato && location.hash === '#confronto') vConfronto(); if (S.v && location.hash.startsWith('#scheda')) { disegnaGrafici(); disegnaProfilo(MR.scheda.giorno(S.l, S.v, S.rel)); } }, 150); });
window.addEventListener('hashchange', instrada);
// con <base href="../"> un link "#…" porterebbe alla cartella sopra: i collegamenti interni cambiano solo l'ancora di questa pagina
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  location.hash = a.getAttribute('href');
});
document.addEventListener('mr-stato', e => annuncia(e.detail));

(async () => {
  disegnaNav('home');
  try { await MR.avvia('IT'); }
  catch (e) { $('#view').innerHTML = `<div class="err" role="alert"><h2>Avvio non riuscito</h2><p>${esc(e.message || e)}</p><p>Apri la pagina dal server locale (vedi LEGGIMI-INTERFACCIA.md), non con doppio clic sul file.</p></div>`; return; }
  instrada();
})();
})();
