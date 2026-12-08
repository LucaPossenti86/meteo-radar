// Cielo animato in testa a ogni pagina (8/12/2026): cambia con la fase del giorno nel posto guardato
// (notte, alba, giorno, tramonto) e, nella scheda, con il tempo del giorno scelto (nuvole, pioggia, temporale,
// neve, nebbia, vento). Lo stile è in cielo.css. Con "riduci movimento" del telefono la scena resta ferma.
(function () {
  'use strict';
  const W = 1200, H = 400;
  const FASI = ['notte', 'alba', 'giorno', 'tramonto'];
  const TEMPI = ['sereno', 'poco-nuvoloso', 'nuvoloso', 'coperto', 'pioggia', 'temporale', 'neve', 'nebbia', 'vento'];
  const NOMI_TEMPO = { sereno: 'sereno', 'poco-nuvoloso': 'poco nuvoloso', nuvoloso: 'nuvoloso', coperto: 'coperto', pioggia: 'pioggia', temporale: 'temporale', neve: 'neve', nebbia: 'nebbia', vento: 'vento forte' };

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
  function postoScheda() {
    const m = location.hash.match(/^#scheda\/([^/]+)/);
    if (!m) return null;
    try { const x = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); return typeof x.la === 'number' ? x : null; } catch (e) { return null; }
  }
  function faseAdesso() {
    const p = postoScheda() || { la: 42.5, lo: 12.5 }, ora = new Date(), s = sole(p.la, p.lo, ora), m = 6e4;
    if (ora < s.alba - 40 * m || ora > s.tramonto + 40 * m) return 'notte';
    if (ora < s.alba + 60 * m) return 'alba';
    if (ora > s.tramonto - 60 * m) return 'tramonto';
    return 'giorno';
  }
  function tempoAdesso() {
    if (!location.hash.startsWith('#scheda')) return { tempo: 'sereno', vento: false };
    const s = document.querySelector('.day[aria-pressed=true] [role=img]');
    const nome = s && s.getAttribute('aria-label');
    const codice = Object.keys(NOMI_TEMPO).find(k => NOMI_TEMPO[k] === nome) || 'sereno';
    // vento: dal riquadro "Vento" della sintesi (forte da 30 km/h, come la prima soglia dell'app)
    const f = [...document.querySelectorAll('.syn .f')].find(x => /^Vento/.test(x.querySelector('.n')?.textContent || ''));
    const v = f ? parseInt(f.querySelector('.v')?.textContent, 10) : NaN;
    return { tempo: codice, vento: v >= 30 };
  }

  // ------------------------------------------------ numeri casuali sempre uguali (la scena non salta a ogni ridisegno)
  function caso(seme) { let s = seme >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

  const CIELO = {
    notte: [['0', '#050d18'], ['.5', '#0c2238'], ['.85', '#173a56'], ['1', '#24506e']],
    alba: [['0', '#16294a'], ['.45', '#3b477a'], ['.72', '#9d6584'], ['.88', '#e9977a'], ['1', '#ffd2a1']],
    giorno: [['0', '#0b4677'], ['.55', '#1a5d92'], ['.8', '#4c92c2'], ['1', '#b4d8ee']],
    tramonto: [['0', '#141c3a'], ['.45', '#472d60'], ['.72', '#a84d5a'], ['.88', '#ea8550'], ['1', '#f9c27a']],
  };
  const CRINALI = { notte: ['#10243a', '#07121e'], alba: ['#3a3858', '#1d2036'], giorno: ['#3a6a88', '#1f455e'], tramonto: ['#382846', '#1a1829'] };
  const NUVOLA = 'M0 0a20 20 0 0 1 20-20a28 28 0 0 1 52-6a22 22 0 0 1 30 26z';
  const LONTANO = 'M0 400V330L60 316 110 326 170 302 220 314 260 306 330 284 390 310 440 304 500 320 560 296 620 310 680 300 740 316 800 292 860 314 910 308 980 322 1040 300 1100 314 1150 304 1200 316V400Z';
  const VICINO = 'M0 400V362L70 350 120 358 190 340 250 354 310 344 380 360 450 342 520 354 590 346 660 362 730 344 800 356 870 342 940 358 1010 350 1080 364 1140 352 1200 358V400Z';

  // A = altezza del disegno (in unità, larghezza sempre 1200): segue la forma della testata,
  // così sole, luna e nuvole restano visibili anche quando la testata è bassa e larga.
  function scena(fase, tempo, vento, seme, A) {
    const r = caso(seme);
    const m = A / 400, f = Math.max(.65, m), S = A - 116 * m; // m: schiacciamento montagne, S: cielo sopra i crinali
    const coperto = ['coperto', 'pioggia', 'temporale', 'neve', 'nebbia'].includes(tempo);
    const id = 'c' + seme + 'h' + A;
    const lx = 1000, ly = Math.round(S * .55); // luna e sole di giorno
    let s = `<svg viewBox="0 0 ${W} ${A}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false"><defs>
      <linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">${CIELO[fase].map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>
      <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".38"/><stop offset=".55" stop-color="#000" stop-opacity=".22"/><stop offset=".85" stop-color="#000" stop-opacity="0"/></linearGradient>
      <radialGradient id="${id}a"><stop offset="0" stop-color="#fff6d8" stop-opacity=".9"/><stop offset=".35" stop-color="#ffd98a" stop-opacity=".45"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}n" gradientUnits="userSpaceOnUse" x1="700" y1="0" x2="1000" y2="0"><stop offset="0" stop-color="#e6ecef" stop-opacity="0"/><stop offset="1" stop-color="#e6ecef"/></linearGradient>
      <mask id="${id}m"><rect width="${W}" height="${A}" fill="#fff"/><circle cx="${lx + 18 * f}" cy="${ly - 12 * f}" r="${32 * f}" fill="#000"/></mask></defs>
      <rect width="${W}" height="${A}" fill="url(#${id}g)"/>`;
    // copertura grigia del cielo
    const grigio = { nuvoloso: .22, coperto: .42, pioggia: .42, neve: .3, nebbia: .28, temporale: .6 }[tempo];
    if (grigio) s += `<rect width="${W}" height="${A}" fill="${tempo === 'temporale' ? '#1f252c' : '#56626c'}" opacity="${grigio}"/>`;
    // stelle
    if (fase === 'notte' || fase === 'alba') {
      const n = fase === 'notte' ? (coperto ? 12 : 70) : 14;
      for (let i = 0; i < n; i++) {
        const x = r() * W, y = r() * S, rr = .6 + r() * 1.3;
        s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rr.toFixed(2)}" fill="#fff" opacity="${(fase === 'alba' ? .35 : .5 + r() * .5).toFixed(2)}" ${i % 3 === 0 ? `class="w-brilla" style="animation-delay:${(r() * 4).toFixed(1)}s"` : ''}/>`;
      }
    }
    // sole o luna
    if (!coperto) {
      if (fase === 'notte') {
        s += `<circle cx="${lx}" cy="${ly}" r="${80 * f}" fill="url(#${id}a)" opacity=".35" class="w-pulsa"/><circle cx="${lx}" cy="${ly}" r="${34 * f}" fill="#f1ecd8" mask="url(#${id}m)"/>`;
      } else {
        const [cx, cy, rr, col] = fase === 'giorno' ? [lx, ly, 44 * f, '#ffe9a8'] : fase === 'alba' ? [880, A - 82 * m, 58 * f, '#ffbe78'] : [1040, A - 82 * m, 60 * f, '#ff9f5e'];
        s += `<circle cx="${cx}" cy="${cy}" r="${rr * 2.6}" fill="url(#${id}a)" class="w-pulsa"/><circle cx="${cx}" cy="${cy}" r="${rr}" fill="${col}"/>`;
      }
    }
    // nuvole (a destra: le scritte stanno a sinistra)
    const quante = { sereno: 0, 'poco-nuvoloso': 3, nuvoloso: 6, coperto: 10, pioggia: 9, temporale: 9, neve: 8, nebbia: 3, vento: 3 }[tempo] || 0;
    const colNuv = tempo === 'temporale' ? '#4a525c' : coperto ? '#c9d1d8' : fase === 'notte' ? '#8796ab' : fase === 'giorno' ? '#ffffff' : '#f3cdbd';
    const opNuv = fase === 'notte' ? .3 : coperto ? .55 : .5;
    for (let i = 0; i < quante; i++) {
      const x = 430 + r() * (W - 430), y = S * (.12 + r() * .6), k = .9 + r() * 1.4;
      s += `<g class="w-nuvola" style="animation-duration:${(70 + r() * 60).toFixed(0)}s;animation-delay:-${(r() * 60).toFixed(0)}s"><path d="${NUVOLA}" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${(k * 1.6 * f).toFixed(2)})" fill="${colNuv}" opacity="${opNuv}"/></g>`;
    }
    // fulmine
    if (tempo === 'temporale') {
      s += `<g class="w-lampo"><path d="M0 0l-36 92h30l-24 78 70-108h-34l28-62z" transform="translate(760 ${(S * .15).toFixed(0)}) scale(${f.toFixed(2)})" fill="#fff3b0"/></g><rect width="${W}" height="${A}" fill="#fff" class="w-flash"/>`;
    }
    // montagne, schiacciate in altezza quando la testata è bassa
    const [cl, cv] = CRINALI[fase];
    s += `<g transform="translate(0 ${A}) scale(1 ${m.toFixed(3)}) translate(0 -400)"><path d="${LONTANO}" fill="${cl}"/><path d="${VICINO}" fill="${cv}"/></g>`;
    // nebbia: sfuma verso sinistra, dove ci sono le scritte
    if (tempo === 'nebbia') {
      for (let i = 0; i < 6; i++) {
        const y = A - (130 - i * 20) * m, x = -100 + r() * 200;
        s += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${W + 200}" height="${(16 * f).toFixed(0)}" rx="8" fill="url(#${id}n)" opacity="${(.3 + r() * .25).toFixed(2)}" class="w-nebbia" style="animation-duration:${(18 + r() * 14).toFixed(0)}s"/>`;
      }
    }
    // pioggia e neve (davanti alle montagne): un campo alto H che scorre e si ripete
    const precip = tempo === 'pioggia' || tempo === 'temporale' ? 'p' : tempo === 'neve' ? 'n' : '';
    if (precip) {
      let g = '';
      const n = Math.round((precip === 'p' ? 150 : 120) * Math.max(.5, m));
      for (let i = 0; i < n; i++) {
        const x = r() * (W + 120), y = r() * H;
        g += precip === 'p' ? `<path d="M${x.toFixed(0)} ${y.toFixed(0)}l-7 20" stroke="#d6e8f7" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/>`
          : `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(1.4 + r() * 2).toFixed(1)}" fill="#fff" opacity="${(.6 + r() * .35).toFixed(2)}"/>`;
      }
      s += `<g class="${precip === 'p' ? 'w-pioggia' : 'w-neve'}"><g>${g}</g><g transform="translate(0 -${H})">${g}</g></g>`;
    }
    // vento
    if (vento || tempo === 'vento') {
      for (let i = 0; i < 6; i++) {
        const x = 560 + r() * 330, y = S * (.2 + r() * .55), l = 130 + r() * 100;
        const d = `M${x.toFixed(0)} ${y.toFixed(0)}c${(l * .35).toFixed(0)} -14 ${(l * .65).toFixed(0)} 14 ${l.toFixed(0)} 0c22 -8 26 -26 8 -30c-12 -2 -18 10 -8 16`;
        s += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round" class="w-vento" style="animation-delay:-${(r() * 3).toFixed(1)}s"/>`;
      }
    }
    // velo scuro a sinistra: le scritte bianche restano leggibili su ogni cielo
    s += `<rect width="${W}" height="${A}" fill="url(#${id}s)"/></svg>`;
    return s;
  }

  // ------------------------------------------------ dove si disegna: la testata di ogni pagina
  const TESTATE = '.head,.homehead,#view>.sech:first-child';
  function aggiorna() {
    if (!document.body.classList.contains('tema-w')) { document.querySelectorAll('.w-scena').forEach(el => el.remove()); return; }
    // per le prove: ?cielo=tramonto,neve nell'indirizzo forza fase e tempo
    const forza = (new URLSearchParams(location.search).get('cielo') || '').split(',');
    const fase = FASI.includes(forza[0]) ? forza[0] : faseAdesso();
    let { tempo, vento } = tempoAdesso();
    if (TEMPI.includes(forza[1])) { tempo = forza[1]; vento = forza[1] === 'vento'; }
    document.body.dataset.wfase = fase;
    document.querySelectorAll(TESTATE).forEach((t, i) => {
      const A = Math.max(160, Math.min(400, Math.round(1200 * t.offsetHeight / Math.max(1, t.offsetWidth) / 20) * 20));
      const chiave = [fase, tempo, vento, A].join('|');
      let el = t.querySelector(':scope > .w-scena');
      if (el && el.dataset.k === chiave) return;
      if (!el) { el = document.createElement('div'); el.className = 'w-scena'; t.prepend(el); }
      el.dataset.k = chiave;
      el.innerHTML = scena(fase, tempo, vento, 7 + i + FASI.indexOf(fase) * 13 + TEMPI.indexOf(tempo) * 31, A);
    });
  }
  let attesa = null;
  const presto = () => { clearTimeout(attesa); attesa = setTimeout(aggiorna, 60); };
  new MutationObserver(m => { if (m.some(x => ![...x.addedNodes].every(n => n.classList && n.classList.contains('w-scena')))) presto(); })
    .observe(document.getElementById('view'), { childList: true, subtree: true });
  window.addEventListener('hashchange', presto);
  window.addEventListener('resize', presto); // la forma della testata cambia con la finestra
  setInterval(aggiorna, 5 * 60000); // la fase cambia da sola con l'ora
  aggiorna();
})();
