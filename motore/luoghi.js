// MOTORE · luoghi: paesi pronti, regioni, città e mete, meteo riassunto di molti posti insieme,
// classifica "dove farà più bello". Niente disegno: solo dati.
// Ricavato dalla parte dati di js/mappa.js e js/preferiti.js di Meteo Radar v38 (7/12/2026).
window.MR = window.MR || {};

MR.luoghiDati = (function () {
  // importanza di un tipo di luogo (più basso = più importante): serve a decidere chi tenere quando non c'è posto per tutti
  const IMPORTANZA = { X: 0, R: 1, P: 2, G: 2.5, M: 3, C: 4, K: 5, S: 6 };
  const TIPI = { R: 'capoluogo di regione', P: 'capoluogo di provincia', M: 'meta', C: 'città', K: 'cima', S: 'passo', G: 'località', X: 'punto scelto' };
  // regioni lontane che non contano per l'inquadratura del paese
  const FUORI_VISTA = { ES: ['Canarie', 'Ceuta', 'Melilla'] };
  const ULTIMO_DETTAGLIATO = 2; // dopodomani: oltre, solo valori giornalieri
  const GIORNI_SETT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const VERSIONE_DATI = '1';

  const meteo = new Map(); // luogo -> {ora, r, vecchio}

  // ------------------------------------------------ caricamento dei file di dati (dati/regioni, dati/luoghi)
  function caricaScript(src) {
    return new Promise((ok, ko) => {
      if (document.querySelector('script[src="' + src + '"]')) return ok();
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => ko(new Error('file non trovato: ' + src));
      document.head.appendChild(s);
    });
  }
  const paesiPronti = () => MR.paesi.features.filter(f => f.properties.pronto).map(f => ({ iso: f.properties.iso, nome: f.properties.nome }));
  const nomePaese = iso => { const f = MR.paesi.features.find(x => x.properties.iso === iso); return f ? f.properties.nome : iso; };
  const paesePronto = iso => MR.paesi.features.some(x => x.properties.iso === iso && x.properties.pronto);
  // carica confini delle regioni e luoghi di un paese (e prepara le sue stazioni in sottofondo)
  async function caricaPaese(iso) {
    await caricaScript('dati/regioni/' + iso + '.js?d=' + VERSIONE_DATI);
    await caricaScript('dati/luoghi/' + iso + '.js?d=' + VERSIONE_DATI);
    MR.luoghi[iso].forEach(l => { l.paese = iso; });
    MR.osservazioni.prepara(iso);
    return { regioni: MR.regioni[iso], luoghi: MR.luoghi[iso] };
  }

  // ------------------------------------------------ dove cade un punto
  const dentro = (x, y, an) => { let c = false; for (let i = 0, j = an.length - 1; i < an.length; j = i++) { const [xi, yi] = an[i], [xj, yj] = an[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  // paese (codice ISO) in cui cade il punto, o null
  function paeseDi(la, lo) {
    for (const f of MR.paesi.features) {
      const g = f.geometry, pol = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      if (pol.some(p => dentro(lo, la, p[0]))) return f.properties.iso;
    }
    return null;
  }
  // regione in cui cade il punto (serve il paese già caricato), o null
  function regioneDi(la, lo, paese) {
    const reg = MR.regioni && MR.regioni[paese || 'IT'];
    if (!reg) return null;
    for (const f of reg.features) {
      const g = f.geometry, pol = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      if (pol.some(p => dentro(lo, la, p[0]) && !p.slice(1).some(b => dentro(lo, la, b)))) return f.properties.nome;
    }
    return null;
  }
  // un punto scelto a mano (es. sulla mappa): diventa un luogo come gli altri. esposto = cima, cresta o passo.
  function puntoScelto(la, lo, nome, esposto) {
    la = +(+la).toFixed(4); lo = +(+lo).toFixed(4);
    const paese = paeseDi(la, lo);
    const l = { n: (nome || '').trim() || 'Punto scelto', la, lo, r: regioneDi(la, lo, paese) || '', p: '', t: 'X', s: 'punto scelto' };
    if (paese) l.paese = paese;
    if (esposto) l.e = 1;
    return l;
  }

  // ------------------------------------------------ elenchi
  const capoluoghi = iso => MR.luoghi[iso].filter(l => l.t === 'R');
  // luoghi di una regione (più i preferiti che non sono nell'elenco), dal più importante
  function luoghiRegione(iso, regione) {
    const extra = MR.preferiti ? MR.preferiti.extraInRegione(regione, iso) : [];
    return MR.luoghi[iso].filter(l => l.r === regione).concat(extra).sort((a, b) => IMPORTANZA[a.t] - IMPORTANZA[b.t]);
  }
  const regioniDi = iso => MR.regioni[iso].features.map(f => f.properties.nome);
  const regioniInquadratura = iso => regioniDi(iso).filter(n => !(FUORI_VISTA[iso] || []).includes(n));

  // ------------------------------------------------ meteo di molti posti (richieste leggere)
  // Riassunto per ogni posto: r.giorni[] con giornata e fasce (simbolo, voto 1–10, tmax, tmin, tmedia, prob, mm…).
  // avviso(testo) riceve i messaggi di stato (rallento, quota…). Restituisce Map luogo -> {ora, r, vecchio}.
  async function meteoDi(luoghi, avviso) {
    const servono = luoghi.filter(p => { const m = meteo.get(p); return !m || Date.now() - m.ora > 60 * 60 * 1000; });
    if (servono.length) {
      // con il vento (dal 7/12/2026 sera): il voto della giornata è lo stesso di scheda e confronto; 1 chiamata in più per punto
      const ris = await MR.meteo.perPunti(servono, avviso || (() => {}), { vento: true });
      ris.forEach((v, p) => meteo.set(p, v));
    }
    const fuori = new Map();
    luoghi.forEach(l => { if (meteo.has(l)) fuori.set(l, meteo.get(l)); });
    return fuori;
  }
  // quando una scheda viene scaricata, il riassunto di quel posto si aggiorna da solo
  document.addEventListener('mr-scheda', e => { if (e.detail && e.detail.luogo && e.detail.v) meteo.set(e.detail.luogo, e.detail.v); });

  // Il valore da usare per un posto in un giorno (rel: -4…+11, 0 = oggi) e in una fascia (-1 = giornata 8–20, 0–3 = notte, mattina, pomeriggio, sera).
  // Oltre dopodomani le fasce non ci sono: vale la giornata. Restituisce {s, temp} oppure null.
  function valore(l, rel, fascia) {
    const m = meteo.get(l);
    if (!m) return null;
    const g = m.r.giorni.find(x => x.rel === rel);
    if (!g) return null;
    const giornata = fascia < 0 || rel > ULTIMO_DETTAGLIATO;
    const s = giornata ? g.giornata : g.fasce[fascia];
    return { s, temp: giornata ? s.tmax : s.tmedia, giorno: g, vecchio: !!m.vecchio, ora: m.ora };
  }
  // "Dove farà più bello": capoluoghi di un paese, dal voto più alto (a parità, dal più caldo)
  async function classificaPaese(iso, rel, fascia, avviso) {
    const cap = capoluoghi(iso);
    await meteoDi(cap, avviso);
    return cap.map(c => ({ luogo: c, regione: c.r, v: valore(c, rel, fascia) })).filter(x => x.v)
      .sort((a, b) => (b.v.s.voto - a.v.s.voto) || (b.v.temp - a.v.temp));
  }
  // luoghi di una regione dal più caldo (si possono passare solo quelli da mostrare)
  async function classificaRegione(iso, regione, rel, fascia, quali, avviso) {
    const lista = quali || luoghiRegione(iso, regione);
    await meteoDi(lista, avviso);
    return lista.map(l => ({ luogo: l, v: valore(l, rel, fascia) })).filter(x => x.v).sort((a, b) => b.v.temp - a.v.temp);
  }
  // Valore per ogni regione (dal suo capoluogo), per colorare le regioni: per = 'voto' | 'temperatura' | 'pioggia'.
  // Nei giorni passati "pioggia" sono i mm caduti, nei giorni futuri la probabilità %.
  async function valoriRegioni(iso, rel, fascia, per, avviso) {
    const cap = capoluoghi(iso);
    await meteoDi(cap, avviso);
    const fuori = {};
    for (const c of cap) {
      const v = valore(c, rel, fascia);
      if (!v) { fuori[c.r] = null; continue; }
      fuori[c.r] = per === 'voto' ? v.s.voto : per === 'temperatura' ? v.temp : (rel < 0 ? v.s.mm : v.s.prob);
    }
    return fuori;
  }
  // i giorni disponibili (dal riassunto di un posto qualsiasi già scaricato): [{rel, data, etichetta}]
  function giorniDisponibili() {
    const m = meteo.values().next().value;
    if (!m) return [];
    return m.r.giorni.map(g => ({ rel: g.rel, data: g.data, etichetta: etichettaGiorno(g.rel, g.data) }));
  }
  function etichettaGiorno(rel, data) {
    if (rel === -1) return 'Ieri'; if (rel === 0) return 'Oggi'; if (rel === 1) return 'Domani'; if (rel === 2) return 'Dopodomani';
    const d = new Date(data + 'T12:00:00');
    return GIORNI_SETT[d.getDay()] + ' ' + d.getDate();
  }
  // da dove viene il dato del giorno (passato ricostruito o previsione)
  const fonteGiorno = rel => rel < 0 ? 'Giorno passato: valori ricostruiti dal servizio (non misure).' : 'Previsione: media dei modelli per famiglie.';
  // ora dell'aggiornamento più vecchio tra i posti
  function aggiornamento(luoghi) {
    const ore = luoghi.map(l => meteo.get(l)).filter(Boolean);
    if (!ore.length) return null;
    return { ora: Math.min(...ore.map(m => m.ora)), vecchio: ore.some(m => m.vecchio) };
  }

  return {
    caricaPaese, caricaScript, paesiPronti, nomePaese, paesePronto, paeseDi, regioneDi, puntoScelto,
    capoluoghi, luoghiRegione, regioniDi, regioniInquadratura, meteoDi, valore, classificaPaese, classificaRegione, valoriRegioni,
    giorniDisponibili, etichettaGiorno, fonteGiorno, aggiornamento, IMPORTANZA, TIPI, ULTIMO_DETTAGLIATO,
  };
})();
