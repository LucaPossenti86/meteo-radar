// MOTORE · allerte ufficiali della Protezione Civile (9/12/2026).
// I file li prepara GitHub dopo ogni bollettino (.github/raccolta/allerte.py): dati/allerte/zone.json dice a quale zona di
// allerta appartiene ogni quadratino di 0,025° dell'Italia, dati/allerte/allerte.json il livello di ogni zona per oggi e
// domani ([idrogeologico, idraulico, temporali]: 0 nessuna, 1 gialla, 2 arancione, 3 rossa).
// Fuori dall'Italia non ci sono zone: perPosto restituisce null.
window.MR = window.MR || {};

MR.allerte = (function () {
  const COLORI = ['nessuna', 'gialla', 'arancione', 'rossa'];
  const LIVELLI_GITA = ['', 'nota', 'attenzione', 'allarme'];
  const VALIDITA = 30 * 60 * 1000;
  let zone = null, allerte = null;

  async function json(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error('allerte ' + r.status);
    return r.json();
  }
  async function carica() {
    if (!zone) zone = { v: await json('dati/allerte/zone.json'), ora: Date.now() };
    if (!allerte || Date.now() - allerte.ora > VALIDITA) allerte = { v: await json('dati/allerte/allerte.json'), ora: Date.now() };
    return { zone: zone.v, allerte: allerte.v };
  }
  // indice della zona del punto (o -1): la riga compressa "zona*quanti,..." si legge fino alla colonna giusta
  function zonaDi(z, la, lo) {
    const r = Math.floor((la - z.area.s) / z.passo), c = Math.floor((lo - z.area.o) / z.passo);
    if (r < 0 || r >= z.righe.length || c < 0) return -1;
    let x = 0;
    for (const pezzo of z.righe[r].split(',')) {
      const [v, n] = pezzo.split('*').map(Number);
      if (c < x + n) return v;
      x += n;
    }
    return -1;
  }
  // { zona, emesso, fonte, giorni: { 'AAAA-MM-GG': { livelli: [idro, idraulico, temporali], massimo, colore, rischi: ['temporali', ...] } } }
  async function perPosto(l) {
    const { zone: z, allerte: a } = await carica();
    const i = zonaDi(z, l.la, l.lo);
    if (i < 0) return null;
    const giorni = {};
    for (const [data, livelli] of Object.entries(a.giorni || {})) {
      const v = livelli[i] || [0, 0, 0], massimo = Math.max(...v);
      giorni[data] = { livelli: v, massimo, colore: COLORI[massimo], livelloGita: LIVELLI_GITA[massimo],
        rischi: a.rischi.filter((_, k) => v[k] === massimo && massimo > 0) };
    }
    return { zona: z.nomi[i].replace(/\?/g, "'"), emesso: a.emesso, fonte: a.fonte, giorni };
  }
  return { perPosto, zonaDi, COLORI };
})();
