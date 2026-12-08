// MOTORE · pioggia adesso e nelle prossime 3 ore (9/12/2026).
//   - adesso: il radar della Protezione Civile nel punto (ultima immagine, ogni 5 minuti), dove il radar arriva;
//   - prossime 3 ore: previsione ogni 15 minuti di Open-Meteo (modelli ad alta risoluzione dove ci sono: ICON-D2, AROME…).
// Costo: 1 chiamata di Open-Meteo. Il radar passa dal "ponte" (vedi interfaccia/radar.js e ponte-radar/).
window.MR = window.MR || {};

MR.prossime = (function () {
  const PONTE = (function () { try { return localStorage.getItem('mr-ponte-radar') || ''; } catch (e) { return ''; } })()
    || 'https://meteo-radar-ponte.luca-possenti.workers.dev';
  const SOGLIA_15 = 0.05; // mm in un quarto d'ora: "piove" (circa 0,2 mm/h)
  const ok = x => x !== null && x !== undefined && !Number.isNaN(x);
  const intensita = mmh => mmh < 1 ? 'debole' : mmh < 4 ? 'moderata' : mmh < 10 ? 'forte' : 'molto forte';

  // pioggia del radar nel punto (mm/h) o null se il radar non lo vede o non risponde
  async function radarNelPunto(l) {
    if (!window.MRradarDPC) return null;
    const base = PONTE.replace(/\/+$/, '');
    const u = await (await fetch(base + '/ultimo')).json();
    if (!u || !u.time) return null;
    const g = MRradarDPC.leggiTiff(await (await fetch(base + '/sri?t=' + u.time)).arrayBuffer());
    const [x, y] = MRradarDPC.versoRadar(l.la, l.lo);
    const c = Math.floor((x - g.x0) / g.dx), r = Math.floor((g.y0 - y) / g.dy);
    if (c < 0 || c >= g.L || r < 0 || r >= g.H) return null;
    const v = g.valori[r * g.L + c];
    return v >= 0 ? { mmh: v, ora: u.time } : null; // -9999: il radar qui non vede
  }
  async function quarti(l) {
    const j = await MR.meteo.richiesta(MR.meteo.URL_PREVISIONI, { latitude: l.la, longitude: l.lo, minutely_15: 'precipitation',
      forecast_minutely_15: 12, timezone: 'auto' }, 1);
    const m = j.minutely_15 || {};
    return (m.time || []).map((t, i) => ({ t, mm: m.precipitation[i] })).filter(x => ok(x.mm));
  }
  // { adesso: {mmh, ora} | null, quarti: [{t, mm}], testo, livello: '' | 'nota' }
  async function perPosto(l) {
    const [radar, q] = await Promise.all([radarNelPunto(l).catch(() => null), quarti(l).catch(() => [])]);
    const piove = x => x.mm >= SOGLIA_15, hhmm = t => t.slice(11, 16);
    let testo;
    const oraPiove = radar ? radar.mmh >= 0.2 : (q[0] && piove(q[0]));
    if (oraPiove) {
      const fine = q.findIndex((x, i) => i > 0 && !piove(x) && (!q[i + 1] || !piove(q[i + 1])));
      testo = 'Piove adesso' + (radar ? ' (' + intensita(radar.mmh) + ', radar)' : '') + (fine > 0 ? ', smette verso le ' + hhmm(q[fine].t) : ', per le prossime 3 ore');
    } else {
      const inizio = q.findIndex(piove);
      if (inizio < 0) testo = q.length ? 'Niente pioggia nelle prossime 3 ore' : 'Previsione dei prossimi minuti non arrivata';
      else {
        const max = Math.max(...q.slice(inizio).map(x => x.mm)) * 4;
        testo = 'Pioggia ' + intensita(max) + ' dalle ' + hhmm(q[inizio].t) + ' circa';
      }
    }
    return { adesso: radar, quarti: q, testo, livello: /^Piove|^Pioggia/.test(testo) ? 'nota' : '' };
  }
  return { perPosto };
})();
