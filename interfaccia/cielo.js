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

  function scena(fase, tempo, vento, seme) {
    const r = caso(seme), linea = false, anim = true; // linea = disegno a tratto, provato e non scelto
    const coperto = ['coperto', 'pioggia', 'temporale', 'neve', 'nebbia'].includes(tempo);
    const id = 'c' + seme;
    let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false"><defs>
      <linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">${CIELO[fase].map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>
      <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".32"/><stop offset=".65" stop-color="#000" stop-opacity="0"/></linearGradient>
      <radialGradient id="${id}a"><stop offset="0" stop-color="#fff6d8" stop-opacity=".9"/><stop offset=".35" stop-color="#ffd98a" stop-opacity=".45"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
      <mask id="${id}m"><rect width="${W}" height="${H}" fill="#fff"/><circle cx="1018" cy="128" r="32" fill="#000"/></mask></defs>
      <rect width="${W}" height="${H}" fill="url(#${id}g)"/>`;
    // copertura grigia del cielo
    const grigio = { nuvoloso: .22, coperto: .42, pioggia: .42, neve: .3, nebbia: .28, temporale: .6 }[tempo];
    if (grigio) s += `<rect width="${W}" height="${H}" fill="${tempo === 'temporale' ? '#1f252c' : '#56626c'}" opacity="${grigio}"/>`;
    // stelle
    if (fase === 'notte' || fase === 'alba') {
      const n = fase === 'notte' ? (coperto ? 12 : 70) : 14;
      for (let i = 0; i < n; i++) {
        const x = r() * W, y = r() * 250, rr = .6 + r() * 1.3;
        s += linea ? `<path d="M${x - rr * 2} ${y}h${rr * 4}M${x} ${y - rr * 2}v${rr * 4}" stroke="#fff" stroke-opacity=".7" stroke-width=".8"/>`
          : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rr.toFixed(2)}" fill="#fff" opacity="${(fase === 'alba' ? .35 : .5 + r() * .5).toFixed(2)}" ${anim && i % 3 === 0 ? `class="w-brilla" style="animation-delay:${(r() * 4).toFixed(1)}s"` : ''}/>`;
      }
    }
    // sole o luna
    if (!coperto) {
      if (fase === 'notte') {
        s += linea ? `<circle cx="1000" cy="140" r="34" fill="none" stroke="#f1ecd8" stroke-width="1.5" mask="url(#${id}m)"/><circle cx="1000" cy="140" r="48" fill="none" stroke="#f1ecd8" stroke-opacity=".3" stroke-dasharray="2 5"/>`
          : `${anim ? `<circle cx="1000" cy="140" r="80" fill="url(#${id}a)" opacity=".35" class="w-pulsa"/>` : ''}<circle cx="1000" cy="140" r="34" fill="#f1ecd8" mask="url(#${id}m)"/>`;
      } else {
        const [cx, cy, rr, col] = fase === 'giorno' ? [1000, 150, 44, '#ffe9a8'] : fase === 'alba' ? [880, 318, 58, '#ffbe78'] : [1040, 318, 60, '#ff9f5e'];
        s += linea ? `<circle cx="${cx}" cy="${cy}" r="${rr}" fill="none" stroke="${col}" stroke-width="1.6"/><circle cx="${cx}" cy="${cy}" r="${rr + 14}" fill="none" stroke="${col}" stroke-opacity=".5"/><circle cx="${cx}" cy="${cy}" r="${rr + 30}" fill="none" stroke="${col}" stroke-opacity=".25" stroke-dasharray="3 6"/>`
          : `<circle cx="${cx}" cy="${cy}" r="${rr * 2.6}" fill="url(#${id}a)" ${anim ? 'class="w-pulsa"' : ''}/><circle cx="${cx}" cy="${cy}" r="${rr}" fill="${col}"/>`;
      }
    }
    // nuvole
    const quante = { sereno: 0, 'poco-nuvoloso': 3, nuvoloso: 6, coperto: 10, pioggia: 9, temporale: 9, neve: 8, nebbia: 3, vento: 3 }[tempo] || 0;
    const colNuv = tempo === 'temporale' ? '#4a525c' : coperto ? '#c9d1d8' : fase === 'notte' ? '#8796ab' : fase === 'giorno' ? '#ffffff' : '#f3cdbd';
    const opNuv = fase === 'notte' ? .3 : coperto ? .55 : .5;
    for (let i = 0; i < quante; i++) {
      const x = 430 + r() * (W - 430), y = 40 + r() * 200, k = .9 + r() * 1.4; // a destra: le scritte stanno a sinistra
      const forma = `<path d="${NUVOLA}" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${(k * 1.6).toFixed(2)})" ${linea ? `fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="${(1.1 / k).toFixed(2)}"` : `fill="${colNuv}" opacity="${opNuv}"`}/>`;
      s += anim ? `<g class="w-nuvola" style="animation-duration:${(70 + r() * 60).toFixed(0)}s;animation-delay:-${(r() * 60).toFixed(0)}s">${forma}</g>` : forma;
    }
    // fulmine
    if (tempo === 'temporale') {
      const f = `<path d="M760 120l-36 92h30l-24 78 70-108h-34l28-62z" ${linea ? 'fill="none" stroke="#fff3b0" stroke-width="2"' : 'fill="#fff3b0"'}/>`;
      s += anim ? `<g class="w-lampo">${f}</g><rect width="${W}" height="${H}" fill="#fff" class="w-flash"/>` : f;
    }
    // montagne
    const [cl, cv] = CRINALI[fase];
    s += linea ? `<path d="${LONTANO}" fill="${cv}" fill-opacity=".35" stroke="#fff" stroke-opacity=".45" stroke-width="1.2"/><path d="${VICINO}" fill="${cv}" stroke="#fff" stroke-opacity=".7" stroke-width="1.4"/>`
      + [0, 1, 2, 3].map(i => `<path d="${VICINO}" transform="translate(0 ${10 + i * 9})" fill="none" stroke="#fff" stroke-opacity="${(.22 - i * .04).toFixed(2)}"/>`).join('')
      : `<path d="${LONTANO}" fill="${cl}"/><path d="${VICINO}" fill="${cv}"/>`;
    // nebbia
    if (tempo === 'nebbia') {
      for (let i = 0; i < 6; i++) {
        const y = 270 + i * 20, x = -100 + r() * 200;
        s += linea ? `<path d="M0 ${y}H${W}" stroke="#fff" stroke-opacity=".5" stroke-dasharray="2 7" stroke-width="2"/>`
          : `<rect x="${x.toFixed(0)}" y="${y}" width="${W + 200}" height="16" rx="8" fill="#e6ecef" opacity="${(.22 + r() * .2).toFixed(2)}" ${anim ? `class="w-nebbia" style="animation-duration:${(18 + r() * 14).toFixed(0)}s"` : ''}/>`;
      }
    }
    // pioggia e neve (davanti alle montagne)
    const precip = tempo === 'pioggia' || tempo === 'temporale' ? 'p' : tempo === 'neve' ? 'n' : '';
    if (precip) {
      let g = '';
      const n = precip === 'p' ? 150 : 120;
      for (let i = 0; i < n; i++) {
        const x = r() * (W + 120), y = r() * H;
        g += precip === 'p' ? `<path d="M${x.toFixed(0)} ${y.toFixed(0)}l-7 20" stroke="#d6e8f7" stroke-opacity="${linea ? .55 : .5}" stroke-width="${linea ? 1 : 1.6}" ${linea ? 'stroke-dasharray="3 3"' : ''} stroke-linecap="round"/>`
          : linea ? `<path d="M${(x - 3).toFixed(0)} ${y.toFixed(0)}h6M${x.toFixed(0)} ${(y - 3).toFixed(0)}v6M${(x - 2).toFixed(0)} ${(y - 2).toFixed(0)}l4 4M${(x + 2).toFixed(0)} ${(y - 2).toFixed(0)}l-4 4" stroke="#fff" stroke-opacity=".75" stroke-width=".9"/>`
            : `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(1.4 + r() * 2).toFixed(1)}" fill="#fff" opacity="${(.6 + r() * .35).toFixed(2)}"/>`;
      }
      s += anim ? `<g class="${precip === 'p' ? 'w-pioggia' : 'w-neve'}"><g>${g}</g><g transform="translate(0 -${H})">${g}</g></g>` : g;
    }
    // vento
    if (vento || tempo === 'vento') {
      for (let i = 0; i < 6; i++) {
        const x = 560 + r() * 330, y = 80 + r() * 190, l = 130 + r() * 100;
        const d = `M${x.toFixed(0)} ${y.toFixed(0)}c${(l * .35).toFixed(0)} -14 ${(l * .65).toFixed(0)} 14 ${l.toFixed(0)} 0c22 -8 26 -26 8 -30c-12 -2 -18 10 -8 16`;
        s += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity="${linea ? .7 : .55}" stroke-width="${linea ? 1.3 : 2.4}" stroke-linecap="round" ${anim ? `class="w-vento" style="animation-delay:-${(r() * 3).toFixed(1)}s"` : ''}/>`;
      }
    }
    // velo scuro a sinistra: le scritte bianche restano leggibili su ogni cielo
    s += `<rect width="${W}" height="${H}" fill="url(#${id}s)"/></svg>`;
    return s;
  }

  // ------------------------------------------------ dove si disegna: la testata di ogni pagina
  const TESTATE = '.head,.homehead,#view>.sech:first-child';
  function aggiorna() {
    if (!document.body.classList.contains('tema-w')) { document.querySelectorAll('.w-scena').forEach(el => el.remove()); return; }
    const fase = faseAdesso(), { tempo, vento } = tempoAdesso();
    document.body.dataset.wfase = fase;
    const chiave = [fase, tempo, vento].join('|');
    document.querySelectorAll(TESTATE).forEach((t, i) => {
      let el = t.querySelector(':scope > .w-scena');
      if (el && el.dataset.k === chiave) return;
      if (!el) { el = document.createElement('div'); el.className = 'w-scena'; t.prepend(el); }
      el.dataset.k = chiave;
      el.innerHTML = scena(fase, tempo, vento, 7 + i + FASI.indexOf(fase) * 13 + TEMPI.indexOf(tempo) * 31);
    });
  }
  let attesa = null;
  const presto = () => { clearTimeout(attesa); attesa = setTimeout(aggiorna, 60); };
  new MutationObserver(m => { if (m.some(x => ![...x.addedNodes].every(n => n.classList && n.classList.contains('w-scena')))) presto(); })
    .observe(document.getElementById('view'), { childList: true, subtree: true });
  window.addEventListener('hashchange', presto);
  setInterval(aggiorna, 5 * 60000); // la fase cambia da sola con l'ora
  aggiorna();
})();
