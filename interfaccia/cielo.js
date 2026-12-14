// Fondale animato di tutta la pagina (13/12/2026, dal mockup approvato da Luca; prima era un cielo solo in testa).
// Combina due cose:
//   1. l'ora in cui l'utente consulta l'app, confrontata con alba e tramonto del posto → notte, alba, giorno, tramonto;
//   2. il tempo nel posto ADESSO (sereno, poco nuvoloso, nuvoloso, coperto, pioggia, temporale, neve, nebbia, vento forte).
// Il posto: nella scheda quello aperto; nelle altre pagine la prima meta dei preferiti (senza preferiti: centro Italia, sereno).
// Nessuna chiamata in più: la scheda arriva con l'evento mr-scheda; per la prima meta si usano i dati leggeri
// che l'app tiene in memoria per un'ora (MR.meteo.perPunti legge prima la memoria; la scheda li salva quando si apre).
// Il disegno: cielo, sole o luna, nuvole, tre catene di monti con la neve, foschia, pini; più in basso fondo scuro
// con curve di livello leggere. Lo stile è in cielo.css. Con "riduci movimento" la scena resta ferma.
// Per le prove: ?cielo=tramonto,neve nell'indirizzo forza fase e tempo.
(function () {
  'use strict';
  const FASI = ['notte', 'alba', 'giorno', 'tramonto'];
  const TEMPI = ['sereno', 'poco-nuvoloso', 'nuvoloso', 'coperto', 'pioggia', 'temporale', 'neve', 'nebbia', 'vento'];
  const CENTRO = { la: 42.5, lo: 12.5 };

  // ------------------------------------------------ alba e tramonto (formula approssimata, ±5 minuti)
  function sole(lat, lon, d) {
    const n = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5), rad = Math.PI / 180;
    const decl = 23.44 * Math.sin(rad * 360 / 365 * (284 + n));
    const B = rad * 360 / 364 * (n - 81), E = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    const c = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl * rad)) / (Math.cos(lat * rad) * Math.cos(decl * rad));
    const Hh = Math.acos(Math.max(-1, Math.min(1, c))) / rad;
    const mezzogiorno = 720 - 4 * lon - E; // minuti UTC
    const utc0 = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return { alba: new Date(utc0 + (mezzogiorno - 4 * Hh) * 6e4), tramonto: new Date(utc0 + (mezzogiorno + 4 * Hh) * 6e4) };
  }
  function fase(p) {
    const ora = new Date(), s = sole(p.la, p.lo, ora), m = 6e4;
    if (ora < s.alba - 40 * m || ora > s.tramonto + 40 * m) return 'notte';
    if (ora < s.alba + 60 * m) return 'alba';
    if (ora > s.tramonto - 60 * m) return 'tramonto';
    return 'giorno';
  }

  // ------------------------------------------------ il posto e il suo tempo adesso
  function postoScheda() {
    const m = location.hash.match(/^#scheda\/([^/]+)/);
    if (!m) return null;
    try { const x = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); return typeof x.la === 'number' ? x : null; } catch (e) { return null; }
  }
  const vicino = (a, b) => a && b && Math.abs(a.la - b.la) < 1e-3 && Math.abs(a.lo - b.lo) < 1e-3;
  let ultimaScheda = null; // { luogo, v } dall'evento mr-scheda
  document.addEventListener('mr-scheda', e => { if (e.detail && e.detail.v) { ultimaScheda = e.detail; presto(); } });

  // tempo di adesso: il simbolo della fascia di oggi in corso nel posto (notte 0-6, mattina 6-12, pomeriggio 12-18, sera 18-24),
  // lo stesso che l'app mostra nella fila dei giorni. I dati leggeri non hanno le singole ore, le fasce sì (scheda e mete).
  // Vento forte: il vento massimo di oggi da 30 km/h (prima soglia che toglie 2 punti al voto).
  function tempoDa(r) {
    const g = r && r.giorni && r.giorni.find(x => x.rel === 0);
    if (!g) return null;
    const h = new Date(Date.now() + (r.utcOffset || 0) * 1000).getUTCHours();
    const f = g.fasce && g.fasce[Math.min(3, Math.floor(h / 6))];
    let t = (f && f.simbolo) || g.simbolo || (g.giornata && g.giornata.simbolo);
    if (t === 'rovesci') t = 'pioggia';
    if (!TEMPI.includes(t)) t = 'sereno';
    return { tempo: t, vento: typeof g.vMax === 'number' && g.vMax >= 30 };
  }
  const meteoPrima = new Map(); // id della meta → {tempo, vento, quando} (per non chiedere a ogni ridisegno)
  // dati leggeri del posto: dalla memoria dell'app (validi un'ora); si scaricano solo se mancano
  async function tempoMeta(id, l) {
    let t = meteoPrima.get(id);
    if (!t || Date.now() - t.quando > 10 * 60e3) {
      try {
        const ris = await MR.meteo.perPunti([l], null);
        const m = ris.get(l);
        t = Object.assign({ quando: Date.now() }, tempoDa(m && m.r) || { tempo: 'sereno', vento: false });
        meteoPrima.set(id, t);
      } catch (e) { t = { tempo: 'sereno', vento: false }; }
    }
    return t;
  }
  async function situazione() {
    const ps = postoScheda();
    if (ps) {
      let t = ultimaScheda && vicino(ultimaScheda.luogo, ps) ? tempoDa(ultimaScheda.v.r) : null;
      if (!t) { // scheda già in memoria (nessun evento): si leggono i suoi dati leggeri, senza scaricare niente
        try { const m = await MR.meteo.leggiMemoria('mappa2:' + ps.la + ',' + ps.lo + ',' + (ps.q ?? '') + (ps.e ? ':e' : '')); t = m && tempoDa(m.r); } catch (e) { /* niente */ }
      }
      return { posto: ps, tempo: t ? t.tempo : 'sereno', vento: t ? t.vento : false };
    }
    let primo = null;
    try { primo = MR.preferiti.tutti()[0] || null; } catch (e) { /* motore non ancora pronto */ }
    if (!primo) return { posto: CENTRO, tempo: 'sereno', vento: false };
    const l = primo.luogo, t = await tempoMeta(primo.id, l);
    return { posto: l, tempo: t.tempo, vento: t.vento };
  }

  // ------------------------------------------------ disegno
  function caso(seme) { let s = seme >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  const CIELO = {
    notte: ['#091a2e', '#14375a', '#2b5d80'],
    alba: ['#16294a', '#6b5a8a', '#e9a07e'],
    giorno: ['#0b4677', '#2a72a8', '#9ccbe6'],
    tramonto: ['#141c3a', '#6b3a64', '#ea8a56'],
  };
  // catene lontane, medie, vicine, pini
  const CRINALI = {
    notte: ['#4f7591', '#2f5874', '#1d4058', '#0f2a3b'],
    alba: ['#76739a', '#4f4d76', '#30345a', '#1a1d36'],
    giorno: ['#7da5c2', '#55849f', '#335f7c', '#1b3d54'],
    tramonto: ['#79577c', '#523c62', '#312646', '#1a1529'],
  };
  const NUVOLA = 'M0 0a20 20 0 0 1 20-20a28 28 0 0 1 52-6a22 22 0 0 1 30 26z';

  // creste disegnate su una larghezza di 1100 e una scena alta 700, poi portate alle misure vere
  function cresta(base, amp, passo, seme) {
    const r = caso(seme), pts = [];
    for (let x = 0; x <= 1160; x += passo[0] + r() * (passo[1] - passo[0])) pts.push([x, base - r() * amp]);
    return pts;
  }
  const poligono = (pts, fondo, w, colore) => `<path d="M0 ${fondo.toFixed(0)} ${pts.map(([x, y]) => `L${x.toFixed(0)} ${y.toFixed(0)}`).join(' ')} L${w} ${fondo.toFixed(0)}Z" fill="${colore}"/>`;
  function neve(pts, quota, op) {
    let s = '';
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i], [xa, ya] = pts[i - 1], [xb, yb] = pts[i + 1];
      if (y < quota && ya > y && yb > y) {
        const t = .32, q = n => n.toFixed(0);
        s += `<path d="M${q(x)} ${q(y)}L${q(x + (xa - x) * t)} ${q(y + (ya - y) * t)}L${q(x + (xa - x) * t * .55)} ${q(y + (ya - y) * t + 6)}L${q(x)} ${q(y + (ya - y) * t * .6 + 4)}L${q(x + (xb - x) * t * .5)} ${q(y + (yb - y) * t + 5)}L${q(x + (xb - x) * t)} ${q(y + (yb - y) * t)}Z"/>`;
      }
    }
    return `<g fill="#e9f1f5" opacity="${op}">${s}</g>`;
  }

  // w, H: misure del fondale in pixel. Hs: altezza della parte con cielo e monti (sotto: fondo scuro).
  function scena(f, tempo, vento, w, H) {
    const r = caso(7 + FASI.indexOf(f) * 13 + TEMPI.indexOf(tempo) * 31);
    const Hs = Math.round(Math.min(700, Math.max(480, w * .64))), k = Hs / 700, kx = w / 1100;
    const coperto = ['coperto', 'pioggia', 'temporale', 'neve', 'nebbia'].includes(tempo);
    const [c0, c1, c2] = CIELO[f], [cl, cm, cv, cp] = CRINALI[f];
    const yy = y => (y * k).toFixed(0);
    let s = `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" aria-hidden="true" focusable="false"><defs>
      <linearGradient id="wf-c" x1="0" y1="0" x2="0" y2="${Hs}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c0}"/><stop offset=".3" stop-color="${c1}"/><stop offset=".62" stop-color="${c2}"/><stop offset=".92" stop-color="#183a52"/><stop offset="1" stop-color="#11293b"/></linearGradient>
      <linearGradient id="wf-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#11293b"/><stop offset="1" stop-color="#0c1f2e"/></linearGradient>
      <radialGradient id="wf-a"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".55"/><stop offset=".45" stop-color="#ffe0a0" stop-opacity=".18"/><stop offset="1" stop-color="#ffe0a0" stop-opacity="0"/></radialGradient>
      <linearGradient id="wf-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cc3d6" stop-opacity="0"/><stop offset=".6" stop-color="#9cc3d6" stop-opacity=".22"/><stop offset="1" stop-color="#9cc3d6" stop-opacity="0"/></linearGradient>
      <linearGradient id="wf-n" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e6ecef" stop-opacity="0"/><stop offset=".5" stop-color="#e6ecef"/><stop offset="1" stop-color="#e6ecef" stop-opacity="0"/></linearGradient>
      <linearGradient id="wf-v" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="${f === 'giorno' ? .3 : .2}"/><stop offset=".6" stop-color="#000" stop-opacity=".08"/><stop offset=".9" stop-color="#000" stop-opacity="0"/></linearGradient>
      <filter id="wf-s"><feGaussianBlur stdDeviation="6"/></filter></defs>
      <rect width="${w}" height="${Hs}" fill="url(#wf-c)"/><rect y="${Hs}" width="${w}" height="${Math.max(0, H - Hs)}" fill="url(#wf-b)"/>`;
    // copertura grigia del cielo
    const grigio = { nuvoloso: .2, coperto: .4, pioggia: .42, neve: .3, nebbia: .3, temporale: .58 }[tempo];
    if (grigio) s += `<rect width="${w}" height="${Hs}" fill="${tempo === 'temporale' ? '#1f252c' : '#56626c'}" opacity="${grigio}"/>`;
    // stelle
    if (f === 'notte' || f === 'alba') {
      const n = Math.round((f === 'notte' ? (coperto ? 14 : 90) : 18) * kx);
      for (let i = 0; i < n; i++) {
        s += `<circle cx="${(r() * w).toFixed(0)}" cy="${(4 + r() * 250 * k).toFixed(0)}" r="${(.6 + r() * .7).toFixed(1)}" fill="#fff" opacity="${(f === 'alba' ? .35 : .35 + r() * .55).toFixed(2)}"${i % 3 === 0 ? ` class="w-brilla" style="animation-delay:${(r() * 4).toFixed(1)}s"` : ''}/>`;
      }
    }
    // sole o luna (a destra: le scritte stanno a sinistra)
    const sx = Math.round(w - Math.min(220, w * .22)), sy = Math.round(70 * k + 10);
    if (!coperto) {
      if (f === 'notte') s += `<circle cx="${sx}" cy="${sy}" r="${Math.round(110 * k)}" fill="url(#wf-a)" opacity=".5" class="w-pulsa"/><circle cx="${sx}" cy="${sy}" r="${Math.round(26 * k + 4)}" fill="#f1ecd8"/><circle cx="${sx + Math.round(12 * k)}" cy="${sy - Math.round(8 * k)}" r="${Math.round(22 * k + 3)}" fill="${c0}" opacity=".85"/>`;
      else {
        const [cx, cy, rr, col] = f === 'giorno' ? [sx, sy, 30 * k + 4, '#fbe39a'] : f === 'alba' ? [w * .7, 330 * k, 38 * k + 4, '#ffbe78'] : [w * .82, 330 * k, 40 * k + 4, '#ff9f5e'];
        s += `<circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${(rr * 4.5).toFixed(0)}" fill="url(#wf-a)" class="w-pulsa"/><circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${rr.toFixed(0)}" fill="${col}"/>`;
      }
    }
    // velature e nuvole
    for (const [cx, cy, rx, ry, op] of [[.16, 150, 170, 16, .1], [.47, 95, 220, 14, .08], [.69, 210, 180, 12, .09], [.3, 260, 140, 10, .07], [.89, 300, 160, 12, .08]]) {
      s += `<ellipse cx="${(cx * w).toFixed(0)}" cy="${yy(cy)}" rx="${(rx * kx).toFixed(0)}" ry="${ry}" fill="#cfe0ea" opacity="${op}" filter="url(#wf-s)"/>`;
    }
    const quante = { sereno: 0, 'poco-nuvoloso': 3, nuvoloso: 6, coperto: 10, pioggia: 9, temporale: 9, neve: 8, nebbia: 3, vento: 3 }[tempo] || 0;
    const colNuv = tempo === 'temporale' ? '#4a525c' : coperto ? '#c9d1d8' : f === 'notte' ? '#8796ab' : f === 'giorno' ? '#ffffff' : '#f3cdbd';
    const opNuv = f === 'notte' ? .3 : coperto ? .5 : .4;
    for (let i = 0; i < Math.round(quante * Math.max(.6, kx)); i++) {
      const x = w * .3 + r() * w * .72, y = 40 + r() * Hs * .14, sc = (.7 + r() * .8) * 1.3 * Math.max(.65, k); // fascia alta: le scritte stanno più in basso
      s += `<g class="w-nuvola" style="animation-duration:${(70 + r() * 60).toFixed(0)}s;animation-delay:-${(r() * 60).toFixed(0)}s"><path d="${NUVOLA}" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${sc.toFixed(2)})" fill="${colNuv}" opacity="${opNuv}"/></g>`;
    }
    if (tempo === 'temporale') s += `<g class="w-lampo"><path d="M0 0l-36 92h30l-24 78 70-108h-34l28-62z" transform="translate(${(w * .68).toFixed(0)} ${(Hs * .12).toFixed(0)}) scale(${k.toFixed(2)})" fill="#fff3b0"/></g><rect width="${w}" height="${Hs}" fill="#fff" class="w-flash"/>`;
    // tre catene di monti con la neve, foschia in mezzo, pini davanti
    const porta = pts => pts.map(([x, y]) => [x * kx, y * k]);
    const lontane = porta(cresta(420, 170, [50, 95], 1)), medie = porta(cresta(500, 120, [40, 80], 2)), vicine = porta(cresta(580, 80, [30, 60], 3));
    s += poligono(lontane, Hs, w, cl) + neve(lontane, 330 * k, f === 'notte' ? .75 : .9);
    s += `<rect y="${yy(380)}" width="${w}" height="${yy(120)}" fill="url(#wf-f)"/>`;
    s += poligono(medie, Hs, w, cm) + neve(medie, 420 * k, f === 'notte' ? .7 : .85);
    s += `<rect y="${yy(470)}" width="${w}" height="${yy(110)}" fill="url(#wf-f)" opacity=".8"/>`;
    s += poligono(vicine, Hs + 20, w, cv);
    let pini = '';
    for (let x = -10; x < w + 10; x += 9 + r() * 13) {
      const h = (22 + r() * 24) * Math.max(.7, k), b = Hs - 60 * k + (r() * 18 - 8);
      pini += `<path d="M${x.toFixed(0)} ${(b - h).toFixed(0)}L${(x - h * .28).toFixed(0)} ${b.toFixed(0)}L${(x + h * .28).toFixed(0)} ${b.toFixed(0)}Z"/>`;
    }
    s += `<g fill="${cp}">${pini}</g><rect y="${(Hs - 60 * k).toFixed(0)}" width="${w}" height="${(60 * k + 20).toFixed(0)}" fill="${cp}"/>`;
    if (tempo === 'nebbia') {
      for (let i = 0; i < 6; i++) s += `<rect x="${(-100 + r() * 200).toFixed(0)}" y="${yy(400 + i * 40)}" width="${w + 200}" height="${(18 * k + 6).toFixed(0)}" rx="9" fill="url(#wf-n)" opacity="${(.3 + r() * .25).toFixed(2)}" class="w-nebbia" style="animation-duration:${(18 + r() * 14).toFixed(0)}s"/>`;
    }
    // pioggia e neve sulla parte alta: un campo alto Hs che scorre e si ripete
    const precip = tempo === 'pioggia' || tempo === 'temporale' ? 'p' : tempo === 'neve' ? 'n' : '';
    if (precip) {
      let g = '';
      const n = Math.round((precip === 'p' ? 170 : 130) * kx);
      for (let i = 0; i < n; i++) {
        const x = r() * (w + 140), y = r() * Hs;
        g += precip === 'p' ? `<path d="M${x.toFixed(0)} ${y.toFixed(0)}l-7 20" stroke="#d6e8f7" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/>`
          : `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(1.4 + r() * 2).toFixed(1)}" fill="#fff" opacity="${(.6 + r() * .35).toFixed(2)}"/>`;
      }
      s += `<svg width="${w}" height="${Hs}" overflow="hidden"><g class="${precip === 'p' ? 'w-pioggia' : 'w-neve'}" style="--wf-h:${Hs}px"><g>${g}</g><g transform="translate(0 -${Hs})">${g}</g></g></svg>`;
    }
    if (vento || tempo === 'vento') {
      for (let i = 0; i < 6; i++) {
        const x = w * .5 + r() * w * .3, y = Hs * (.12 + r() * .3), l = 130 + r() * 100;
        s += `<path d="M${x.toFixed(0)} ${y.toFixed(0)}c${(l * .35).toFixed(0)} -14 ${(l * .65).toFixed(0)} 14 ${l.toFixed(0)} 0c22 -8 26 -26 8 -30c-12 -2 -18 10 -8 16" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round" class="w-vento" style="animation-delay:-${(r() * 3).toFixed(1)}s"/>`;
      }
    }
    // curve di livello leggere nella parte bassa (carattere cartografico dell'app)
    let curve = '';
    for (let y0 = Hs + 40; y0 < H; y0 += 420) {
      for (let j = 0; j < 5; j++) {
        const y = y0 + j * 26;
        curve += `<path d="M-20 ${y}C${(w * .2).toFixed(0)} ${y - 40 + j * 6},${(w * .45).toFixed(0)} ${y + 38 - j * 5},${(w * .7).toFixed(0)} ${y - 10}S${w + 40} ${y + 20},${w + 40} ${y + 20}"/>`;
      }
    }
    s += `<g fill="none" stroke="#7fb0c8" stroke-width="1" opacity=".09">${curve}</g>`;
    // velo scuro a sinistra in alto: le scritte bianche restano leggibili su ogni cielo
    s += `<rect width="${w}" height="${Hs}" fill="url(#wf-v)"/></svg>`;
    return s;
  }

  // ------------------------------------------------ dove si disegna: un livello dietro a <main>, alto quanto la pagina
  let livello = null, ultimaChiave = '', giro = 0;
  async function aggiorna() {
    const main = document.getElementById('view'), app = main && main.parentElement;
    if (!main || !document.body.classList.contains('tema-w')) { if (livello) { livello.remove(); livello = null; } return; }
    const mio = ++giro;
    const forza = (new URLSearchParams(location.search).get('cielo') || '').split(',');
    const sit = await situazione();
    if (mio !== giro) return; // nel frattempo è partito un altro aggiornamento
    const f = FASI.includes(forza[0]) ? forza[0] : fase(sit.posto);
    let { tempo, vento } = sit;
    if (TEMPI.includes(forza[1])) { tempo = forza[1]; vento = forza[1] === 'vento'; }
    document.body.dataset.wfase = f;
    document.body.dataset.wtempo = tempo;
    if (!livello) { livello = document.createElement('div'); livello.className = 'w-fondale'; app.prepend(livello); }
    const w = main.offsetWidth, H = Math.max(main.offsetHeight, window.innerHeight);
    Object.assign(livello.style, { left: main.offsetLeft + 'px', top: main.offsetTop + 'px', width: w + 'px', height: H + 'px' });
    const alto = Math.ceil(H / 200) * 200; // si ridisegna solo quando la pagina cresce di un bel pezzo
    const chiave = [f, tempo, vento, w, alto].join('|');
    if (chiave === ultimaChiave) return;
    ultimaChiave = chiave;
    livello.innerHTML = scena(f, tempo, vento, w, alto);
  }
  let attesa = null;
  function presto() { clearTimeout(attesa); attesa = setTimeout(aggiorna, 80); }
  new MutationObserver(presto).observe(document.getElementById('view'), { childList: true, subtree: true });
  window.addEventListener('hashchange', presto);
  window.addEventListener('resize', presto);
  document.addEventListener('mr-preferiti', presto);
  setInterval(aggiorna, 5 * 60000); // la fase e il tempo cambiano da soli con l'ora
  presto();
})();
