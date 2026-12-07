// MOTORE · nomi dei simboli del tempo. I calcoli (js/previsione.js) scelgono uno di questi codici;
// come disegnarli lo deciderà la nuova interfaccia (nel vecchio Meteo Radar erano piccoli disegni SVG).
window.MR = window.MR || {};

MR.simboli = (function () {
  const nomi = {
    'sereno': 'sereno', 'poco-nuvoloso': 'poco nuvoloso', 'nuvoloso': 'nuvoloso', 'coperto': 'coperto',
    'nebbia': 'nebbia', 'rovesci': 'rovesci', 'pioggia': 'pioggia', 'neve': 'neve',
    'temporale': 'temporale', 'nessun-dato': 'nessun dato',
  };
  // ogni simbolo esiste di giorno e di notte (notte: true quando il sole è sotto l'orizzonte)
  const CODICI = Object.keys(nomi);
  return { nomi, CODICI };
})();
