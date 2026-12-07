// MOTORE · preferiti: elenco salvato nel browser (localStorage 'mr_preferiti', stessa chiave di Meteo Radar,
// quindi sulla stessa pagina pubblicata i preferiti già salvati restano), rinomina, riordino, link, esporta e importa,
// meteo riassunto di oggi e domani con il valore corretto dove c'è una stazione vera.
// Niente disegno. Ogni cambio manda l'evento 'mr-preferiti' sul documento.
window.MR = window.MR || {};

MR.preferiti = (function () {
  const CHIAVE = 'mr_preferiti', CHIAVE_EXPORT = 'mr_preferiti_esportati';
  const CAMPI = ['n', 'la', 'lo', 'q', 'e', 'r', 'p', 't', 's', 'paese'];
  const TIPI_OK = ['R', 'P', 'G', 'M', 'C', 'K', 'S', 'X'];
  const oggetti = new Map(); // id -> luogo (sempre lo stesso oggetto: si può usare come chiave)

  function inElenco(prova) {
    for (const lista of Object.values(MR.luoghi || {})) { const l = lista.find(prova); if (l) return l; }
    return null;
  }
  function idDi(l) {
    const lista = MR.luoghi && MR.luoghi[l.paese || 'IT'];
    return (lista && lista.includes(l)) ? 'L:' + l.n + '|' + l.r : 'P:' + l.la.toFixed(4) + ',' + l.lo.toFixed(4);
  }
  function leggi() { try { return JSON.parse(localStorage.getItem(CHIAVE) || '[]'); } catch (e) { return []; } }
  function salva(a) {
    try { localStorage.setItem(CHIAVE, JSON.stringify(a)); } catch (e) { /* memoria piena */ }
    document.dispatchEvent(new CustomEvent('mr-preferiti'));
  }
  function compatto(l) { const o = {}; CAMPI.forEach(k => { if (l[k] !== undefined && l[k] !== null && l[k] !== '') o[k] = l[k]; }); return o; }
  // Un luogo arrivato da fuori (link o file): numeri dove servono numeri, testi corti, nient'altro.
  // Così un link preparato apposta non può infilare pezzi di pagina (o codice) nei preferiti.
  function pulito(x) {
    if (!x || typeof x !== 'object') return null;
    const la = Number(x.la), lo = Number(x.lo);
    if (typeof x.la !== 'number' || typeof x.lo !== 'number' || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
    const testo = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    const l = { n: testo(x.n, 80) || 'Posto', la, lo };
    if (typeof x.q === 'number' && Number.isFinite(x.q)) l.q = Math.round(x.q);
    if (x.e) l.e = 1;
    for (const k of ['r', 'p', 's']) { const v = testo(x[k], 80); if (v) l[k] = v; }
    l.t = TIPI_OK.includes(x.t) ? x.t : 'X';
    if (typeof x.paese === 'string' && /^[A-Z]{2}$/.test(x.paese)) l.paese = x.paese;
    return l;
  }
  // il luogo vero: per quelli dell'elenco è l'oggetto dell'elenco
  function luogo(p) {
    if (oggetti.has(p.id)) return oggetti.get(p.id);
    let l = null;
    if (p.id.startsWith('L:')) l = inElenco(x => 'L:' + x.n + '|' + x.r === p.id);
    if (!l) l = Object.assign({ paese: 'IT' }, p.l); // i preferiti più vecchi erano tutti in Italia
    oggetti.set(p.id, l);
    return l;
  }

  // ------------------------------------------------ elenco
  function contiene(l) { const id = idDi(l); return leggi().some(p => p.id === id); }
  function cambia(l) {
    const id = idDi(l);
    let a = leggi();
    if (a.some(p => p.id === id)) a = a.filter(p => p.id !== id);
    else { a.push({ id, nome: l.n, l: compatto(l) }); oggetti.set(id, l); }
    salva(a);
  }
  // [{id, nome (quello scelto da te), luogo}]
  function tutti() { return leggi().map(p => ({ id: p.id, nome: p.nome, luogo: luogo(p) })); }
  function rinomina(id, nome) { const a = leggi(), p = a.find(x => x.id === id); if (!p) return; p.nome = (nome || '').trim().slice(0, 60) || p.l.n; salva(a); }
  // sposta di un posto (d = -1 su, +1 giù)
  function sposta(id, d) { const a = leggi(), i = a.findIndex(x => x.id === id), j = i + d; if (i < 0 || j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; salva(a); }
  function togli(id) { salva(leggi().filter(x => x.id !== id)); }
  // il luogo è cambiato (es. ha preso la regione): si aggiorna la copia salvata
  function aggiornaCopia(l) { const id = idDi(l), a = leggi(), p = a.find(x => x.id === id); if (p) { p.l = compatto(l); salva(a); } }
  // i preferiti che non sono nell'elenco dei luoghi di una regione
  function extraInRegione(regione, paese) {
    return tutti().filter(x => x.luogo.r === regione && (x.luogo.paese || 'IT') === paese && !(MR.luoghi[paese] || []).includes(x.luogo)).map(x => x.luogo);
  }
  // dopo aver caricato l'elenco di un altro paese: i preferiti di quel paese tornano a essere i luoghi dell'elenco
  function ricollega() {
    let cambiato = false;
    for (const p of leggi()) {
      if (!p.id.startsWith('L:')) continue;
      const l = inElenco(x => 'L:' + x.n + '|' + x.r === p.id);
      if (l && oggetti.get(p.id) !== l) { oggetti.set(p.id, l); cambiato = true; }
    }
    if (cambiato) document.dispatchEvent(new CustomEvent('mr-preferiti'));
  }
  // paesi dei preferiti (per caricare i loro elenchi all'avvio)
  const paesi = () => [...new Set(tutti().map(x => x.luogo.paese).filter(Boolean))];

  // ------------------------------------------------ meteo di un preferito (oggi e domani)
  // {media: giorni del riassunto, corretti: {data: {tmin, tmax}} o null, riferimento: stazione o null}
  async function meteoDi(l) {
    const ris = await MR.meteo.perPunti([l], null, { vento: true }); // ogni giorno ha anche g.vento (7/12/2026)
    const m = ris.get(l);
    const out = { media: m ? m.r.giorni : null, corretti: null, riferimento: null };
    try {
      let quota = l.q;
      if (typeof quota !== 'number') quota = (await MR.quota.tipoPosto(l)).quota;
      const modelli = MR.scheda.modelliPer(l);
      const p = await MR.correzione.pagella(l, quota, modelli);
      // il valore corretto solo se ha imparato da una stazione vera, come nella scheda
      if (p && p.riferimento && ((p.riferimento.tipo === 'stazione' && (p.usa || p.usaMin || p.usaMax)) || (p.riferimento.estremi && (p.usaMin || p.usaMax)))) {
        const chiave = 'prefT1:' + l.la + ',' + l.lo + ',' + quota;
        let t = await MR.meteo.leggiMemoria(chiave);
        if (!t || Date.now() - t.ora > MR.meteo.VALIDITA_MS) {
          const j = await MR.meteo.richiesta(MR.meteo.URL_PREVISIONI, { latitude: l.la, longitude: l.lo, elevation: quota, hourly: 'temperature_2m',
            models: modelli.map(x => x[0]).join(','), forecast_days: 3, timezone: 'auto' }, modelli.length / 10);
          t = { ora: Date.now(), hourly: j.hourly };
          MR.meteo.scriviMemoria(chiave, t);
        }
        const oggi = t.hourly.time[0].slice(0, 10);
        out.corretti = MR.correzione.estremi(p, t.hourly, oggi) || null;
        out.riferimento = p.riferimento;
      }
    } catch (e) { /* senza correzione resta la media */ }
    return out;
  }

  // ------------------------------------------------ link, esporta, importa
  const inBase64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const daBase64 = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
  // link con tutti i preferiti dentro (stesso formato di Meteo Radar: #preferiti=…)
  function link(indirizzoPagina) {
    const righe = leggi().map(p => [p.nome].concat(CAMPI.map(k => p.l[k] ?? null)));
    return (indirizzoPagina || location.origin + location.pathname) + '#preferiti=' + inBase64(JSON.stringify(righe));
  }
  // legge i preferiti contenuti in un indirizzo (senza aggiungerli): restituisce l'elenco, vuoto se non ce ne sono
  function daLink(indirizzo) {
    const m = String(indirizzo || location.hash).match(/preferiti=([A-Za-z0-9_-]+)/);
    if (!m) return [];
    try {
      return JSON.parse(daBase64(m[1])).map(r => {
        const l = {}; CAMPI.forEach((k, i) => { if (r[i + 1] !== null && r[i + 1] !== undefined) l[k] = r[i + 1]; });
        const id = inElenco(x => x.n === l.n && x.r === l.r && Math.abs(x.la - l.la) < 1e-3) ? 'L:' + l.n + '|' + l.r : null;
        return { id, nome: r[0], l };
      });
    } catch (e) { return []; } // link rovinato
  }
  // unisce senza doppioni; restituisce quanti ne ha aggiunti
  function unisci(nuovi) {
    const a = leggi();
    let n = 0;
    for (const x of nuovi) {
      const l = x && pulito(x.l);
      if (!l) continue;
      const id = typeof x.id === 'string' && x.id.length < 200 && /^L:/.test(x.id) ? x.id : 'P:' + l.la.toFixed(4) + ',' + l.lo.toFixed(4);
      if (a.some(p => p.id === id)) continue;
      a.push({ id, nome: String(x.nome || l.n).slice(0, 60), l }); n++;
    }
    salva(a);
    return n;
  }
  // testo del file di esportazione (meteo-radar-preferiti.json); segna la data dell'ultima copia
  function esporta() {
    try { localStorage.setItem(CHIAVE_EXPORT, String(Date.now())); } catch (e) { /* niente */ }
    return JSON.stringify({ tipo: 'meteo-radar-preferiti', versione: 1, preferiti: leggi() }, null, 1);
  }
  // legge il testo di un file esportato e aggiunge i preferiti; restituisce quanti ne ha aggiunti (errore se il file non va)
  function importa(testo) {
    const j = JSON.parse(testo);
    if (j.tipo !== 'meteo-radar-preferiti' || !Array.isArray(j.preferiti)) throw new Error('non è un file di preferiti');
    return unisci(j.preferiti);
  }
  // vero se conviene ricordare di esportarli (almeno 3 preferiti e nessuna copia da più di 30 giorni)
  function daRicordare() {
    const ultima = +(localStorage.getItem(CHIAVE_EXPORT) || 0);
    return leggi().length >= 3 && Date.now() - ultima > 30 * 86400000;
  }

  return { tutti, contiene, cambia, rinomina, sposta, togli, aggiornaCopia, extraInRegione, ricollega, paesi, meteoDi,
    link, daLink, unisci, esporta, importa, daRicordare, idDi };
})();
