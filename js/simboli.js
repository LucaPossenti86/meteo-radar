// Icone meteo disegnate apposta (linee semplici), versione giorno e notte.
window.MR = window.MR || {};

MR.simboli = (function () {
  const sole = '<g stroke="#C2410C"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></g>';
  const luna = '<path stroke="#475569" d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z"/>';
  const soleP = '<g stroke="#C2410C"><circle cx="8" cy="8" r="3"/><path d="M8 2.5v1M2.5 8h1M4.1 4.1l.7.7M11.9 4.1l-.7.7"/></g>';
  const lunaP = '<path stroke="#475569" d="M11 9.5A4.5 4.5 0 1 1 5.5 4 3.6 3.6 0 0 0 11 9.5z"/>';
  const nubeP = '<path stroke="#475569" fill="#fff" d="M9 20h9a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 9.2 13.6 3.2 3.2 0 0 0 9 20z"/>';
  const nube = '<path stroke="#475569" fill="#fff" d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 11 3.5 3.5 0 0 0 7 18z"/>';
  const nubeAlta = '<path stroke="#475569" fill="#fff" d="M7 14h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 7 3.5 3.5 0 0 0 7 14z"/>';
  const nubeScura = '<path stroke="#334155" fill="#CBD5E1" d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 11 3.5 3.5 0 0 0 7 18z"/>';
  const gocce = '<path stroke="#1D4ED8" d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>';
  const goccia = '<path stroke="#1D4ED8" d="M12 17l-1 3"/>';
  const fiocchi = '<path stroke="#0369A1" d="M8 18h.01M12 20h.01M16 18h.01M10 22h.01M14 22h.01"/>';
  const fulmine = '<path stroke="#CA8A04" d="M12 15l-2 4h3l-2 4"/>';
  const nebbia = '<path stroke="#475569" d="M4 8h16M3 12h18M5 16h14M8 20h8"/>';

  const forme = {
    'sereno': [sole, luna],
    'poco-nuvoloso': [soleP + nubeP, lunaP + nubeP],
    'nuvoloso': [nube, nube],
    'coperto': [nubeScura, nubeScura],
    'nebbia': [nebbia, nebbia],
    'rovesci': [soleP + '<g transform="translate(0,-3)">' + nubeP + '</g>' + goccia, lunaP + '<g transform="translate(0,-3)">' + nubeP + '</g>' + goccia],
    'pioggia': [nubeAlta + gocce, nubeAlta + gocce],
    'neve': [nubeAlta + fiocchi, nubeAlta + fiocchi],
    'temporale': [nubeAlta + fulmine, nubeAlta + fulmine],
    'nessun-dato': ['<path stroke="#94A3B8" d="M8 12h8"/>', '<path stroke="#94A3B8" d="M8 12h8"/>'],
  };
  const nomi = {
    'sereno': 'sereno', 'poco-nuvoloso': 'poco nuvoloso', 'nuvoloso': 'nuvoloso', 'coperto': 'coperto',
    'nebbia': 'nebbia', 'rovesci': 'rovesci', 'pioggia': 'pioggia', 'neve': 'neve',
    'temporale': 'temporale', 'nessun-dato': 'nessun dato',
  };

  function svg(codice, notte, dim) {
    const f = forme[codice] || forme['nessun-dato'];
    const d = dim || 24;
    return '<svg class="ico" width="' + d + '" height="' + d + '" viewBox="0 0 24 24" fill="none" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="' + nomi[codice] + '">' +
      (notte ? f[1] : f[0]) + '</svg>';
  }
  return { svg, nomi };
})();
