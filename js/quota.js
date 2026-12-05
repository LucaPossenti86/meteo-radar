// Tipo di posto dalle quote intorno (9 punti: il posto e 8 punti a 2,5 km).
// Costa 9 chiamate la prima volta; poi resta in memoria per sempre.
window.MR = window.MR || {};

MR.quota = (function () {
  const URL_QUOTE = 'https://api.open-meteo.com/v1/elevation';
  const RAGGIO_KM = 2.5;

  function puntiIntorno(la, lo) {
    const p = [[la, lo]];
    const dLa = RAGGIO_KM / 111.2, dLo = RAGGIO_KM / (111.2 * Math.cos(la * Math.PI / 180));
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      p.push([+(la + dLa * Math.cos(a)).toFixed(4), +(lo + dLo * Math.sin(a)).toFixed(4)]);
    }
    return p;
  }

  async function tipoPosto(luogo) {
    const chiave = 'quota1:' + luogo.la + ',' + luogo.lo;
    const m = await MR.meteo.leggiMemoria(chiave);
    if (m) return m;
    const p = puntiIntorno(luogo.la, luogo.lo);
    const j = await MR.meteo.richiesta(URL_QUOTE, {
      latitude: p.map(x => x[0]).join(','), longitude: p.map(x => x[1]).join(','),
    }, p.length);
    const r = classifica(j.elevation);
    MR.meteo.scriviMemoria(chiave, r);
    return r;
  }

  // q: quote [centro, 8 intorno]
  function classifica(q) {
    const centro = q[0], giro = q.slice(1);
    const mare = giro.filter(x => x === 0).length;
    const mediaGiro = giro.reduce((s, x) => s + x, 0) / giro.length;
    const alto = Math.max(...q), basso = Math.min(...q);
    const dislivello = centro - mediaGiro; // positivo: il posto sta più in alto di ciò che ha intorno
    let tipo;
    if (mare >= 1 && centro < 200) tipo = 'costa';
    else if (dislivello > 150 && centro >= alto - 30) tipo = 'cima o cresta';
    else if (dislivello < -150) tipo = 'fondovalle o conca';
    else if (alto - basso > 300) tipo = 'pendio';
    else if (alto - basso < 60 && centro < 400) tipo = 'pianura';
    else tipo = 'collina';
    return { tipo, quota: Math.round(centro), dislivello: Math.round(dislivello), mare: mare >= 1, quote: q };
  }

  return { tipoPosto, classifica, puntiIntorno };
})();
