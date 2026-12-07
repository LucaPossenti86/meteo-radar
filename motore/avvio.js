// MOTORE · avvio. Da caricare per ultimo, dopo i dati di base e gli altri file del motore, in quest'ordine:
//   dati/paesi.js, dati/stazioni.js, dati/stazioni_vicine.js, dati/valanghe_IT.js,
//   motore/nomi.js, motore/previsione.js, motore/meteo.js, motore/quota.js, motore/stazioni.js, motore/correzione.js,
//   motore/scheda.js, motore/luoghi.js, motore/preferiti.js, motore/confronto.js, motore/ricerca.js, motore/avvio.js
// Poi: await MR.avvia()  → carica l'Italia e i paesi dei preferiti e del confronto, e pulisce la memoria vecchia.
window.MR = window.MR || {};

MR.avvia = async function (paeseIniziale) {
  const iso = paeseIniziale || 'IT';
  await MR.luoghiDati.caricaPaese(iso);
  // i paesi dei preferiti e del confronto: i loro elenchi servono per riconoscere i luoghi salvati
  const usati = new Set(MR.preferiti.paesi().concat(MR.confronto.paesi()));
  for (const p of usati) if (p !== iso && MR.luoghiDati.paesePronto(p)) { try { await MR.luoghiDati.caricaPaese(p); } catch (e) { /* si va avanti */ } }
  MR.preferiti.ricollega();
  // la memoria dei dati meteo si tiene pulita da sola (dopo qualche secondo, per non rallentare l'avvio)
  setTimeout(() => MR.meteo.pulisciMemoria(), 8000);
  return { paese: iso, paesi: MR.luoghiDati.paesiPronti() };
};
