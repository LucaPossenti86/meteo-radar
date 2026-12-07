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

// Scala dei colori della temperatura (v32): fasce di 5 °C ancorate a 0 °C, un colore pieno per fascia.
// La stessa sui segni della mappa, sulle regioni, nei giorni, nella tabella ora per ora, nella linea del grafico e nella legenda.
// Solo colori: le temperature restano quelle dei dati.
MR.temperatura = (function () {
  // [inizio della fascia, colore]: la prima fascia vale anche sotto -15 °C, l'ultima anche oltre +30 °C
  const SCALA = [[-20, '#312E81'], [-15, '#1D4ED8'], [-10, '#2563EB'], [-5, '#0284C7'], [0, '#38BDF8'], [5, '#5EEAD4'],
    [10, '#86EFAC'], [15, '#FDE047'], [20, '#FDBA74'], [25, '#FB7185'], [30, '#DC2626']];
  // nomi delle fasce per la legenda
  const NOMI = ['sotto -15 °C', 'da -15 a -10 °C', 'da -10 a -5 °C', 'da -5 a 0 °C', 'da 0 a +5 °C', 'da +5 a +10 °C',
    'da +10 a +15 °C', 'da +15 a +20 °C', 'da +20 a +25 °C', 'da +25 a +30 °C', 'oltre +30 °C'];
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  // colore della fascia in cui cade la temperatura (0 °C apre la fascia da 0 a +5)
  function colore(t) {
    if (t === null || t === undefined || Number.isNaN(t)) return null;
    let c = SCALA[0][1];
    for (let i = 1; i < SCALA.length; i++) if (t >= SCALA[i][0]) c = SCALA[i][1];
    return c;
  }
  // scritta scura o bianca sopra il colore: quella che si legge meglio
  function testo(c) {
    const l = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    const L = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? '#0F172A' : '#FFFFFF';
  }
  return { SCALA, NOMI, colore, testo };
})();
