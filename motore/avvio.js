// MOTORE · avvio. Da caricare per ultimo, dopo i dati di base e gli altri file del motore, in quest'ordine:
//   dati/paesi.js, dati/stazioni.js, dati/stazioni_vicine.js, dati/valanghe_IT.js,
//   motore/nomi.js, motore/previsione.js, motore/meteo.js, motore/quota.js, motore/stazioni.js, motore/correzione.js,
//   motore/scheda.js, motore/luoghi.js, motore/preferiti.js, motore/confronto.js, motore/ricerca.js, motore/avvio.js
// Poi: await MR.avvia()  → carica l'Italia e i paesi dei preferiti e del confronto, e pulisce la memoria vecchia.
window.MR = window.MR || {};

MR.avvia = async function (paeseIniziale) {
  const iso = paeseIniziale || 'IT';
  // regole della pioggia scelte dalla pagella (dati/verifica/pioggia.json, rifatta ogni mattina su GitHub): si leggono
  // insieme all'Italia; se non arrivano in 4 secondi restano le regole di partenza
  const regole = Promise.race([
    fetch('dati/verifica/pioggia.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)),
    new Promise(ok => setTimeout(() => ok(null), 4000)),
  ]).then(j => { if (j) { MR.previsione.PAGELLA = j; MR.previsione.impostaRegole(j.regole); } }).catch(() => null);
  // regole dell'affidabilità (dati/verifica/affidabilita.json, stessa pagella del mattino): misura dello scarto e soglie
  const regoleAff = Promise.race([
    fetch('dati/verifica/affidabilita.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)),
    new Promise(ok => setTimeout(() => ok(null), 4000)),
  ]).then(j => { if (j) { MR.previsione.PAGELLA_AFF = j; MR.previsione.impostaRegole(j.regole); } }).catch(() => null);
  await MR.luoghiDati.caricaPaese(iso);
  await regole;
  await regoleAff;
  // i paesi dei preferiti e del confronto: i loro elenchi servono per riconoscere i luoghi salvati
  const usati = new Set(MR.preferiti.paesi().concat(MR.confronto.paesi()));
  for (const p of usati) if (p !== iso && MR.luoghiDati.paesePronto(p)) { try { await MR.luoghiDati.caricaPaese(p); } catch (e) { /* si va avanti */ } }
  MR.preferiti.ricollega();
  // la memoria dei dati meteo si tiene pulita da sola (dopo qualche secondo, per non rallentare l'avvio)
  setTimeout(() => MR.meteo.pulisciMemoria(), 8000);
  return { paese: iso, paesi: MR.luoghiDati.paesiPronti() };
};
