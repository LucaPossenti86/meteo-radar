// MOTORE · confronto tra località (massimo 4): elenco salvato nel browser (localStorage 'mr_confronto',
// stessa chiave di Meteo Radar) e tabella dei giorni con il posto migliore di ogni giorno.
// Niente disegno. Ogni cambio manda l'evento 'mr-confronto'; se esce un posto perché sono già 4, l'evento 'mr-stato'.
window.MR = window.MR || {};

MR.confronto = (function () {
  const CHIAVE = 'mr_confronto', MAX = 4;
  const CAMPI = ['n', 'la', 'lo', 'q', 'e', 'r', 'p', 't', 's', 'paese'];
  const id = l => l.n + '|' + l.r + (l.t === 'G' || l.t === 'X' ? '|' + l.la + ',' + l.lo : '');
  const copie = new Map(); // id -> luogo ricostruito (sempre lo stesso oggetto)

  // ogni voce: {id, l: copia del luogo}; le voci più vecchie (solo il testo "nome|regione") erano in Italia
  function leggi() {
    let a;
    try { a = JSON.parse(localStorage.getItem(CHIAVE) || '[]'); } catch (e) { a = []; }
    return a.map(x => typeof x === 'string' ? { id: x, l: null } : x);
  }
  function salva(a) { try { localStorage.setItem(CHIAVE, JSON.stringify(a)); } catch (e) { /* pieno */ } document.dispatchEvent(new CustomEvent('mr-confronto')); }
  function contiene(l) { return leggi().some(x => x.id === id(l)); }
  // mette o toglie; se sono già 4 esce il più vecchio. Restituisce il nome di chi è uscito, o null.
  function cambia(l) {
    let a = leggi(), uscito = null;
    if (a.some(x => x.id === id(l))) a = a.filter(x => x.id !== id(l));
    else {
      if (a.length >= MAX) {
        const u = a.shift();
        uscito = u && (u.l ? u.l.n : String(u.id).split('|')[0]);
        document.dispatchEvent(new CustomEvent('mr-stato', { detail: 'Il confronto tiene al massimo ' + MAX + ' posti: ho tolto ' + uscito + '.' }));
      }
      const c = {}; CAMPI.forEach(k => { if (l[k] !== undefined && l[k] !== null && l[k] !== '') c[k] = l[k]; });
      a.push({ id: id(l), l: c });
    }
    salva(a);
    return uscito;
  }
  function trova(x) {
    for (const lista of Object.values(MR.luoghi || {})) { const l = lista.find(y => id(y) === x.id); if (l) return l; }
    if (!x.l) return null;
    if (!copie.has(x.id)) copie.set(x.id, Object.assign({}, x.l));
    return copie.get(x.id);
  }
  function luoghi() { return leggi().map(trova).filter(Boolean); }
  function svuota() { salva([]); }
  function paesi() { return [...new Set(leggi().map(x => x.l && x.l.paese).filter(Boolean))]; }

  // Tabella del confronto: da oggi a 7 giorni. Per ogni giorno e ogni posto: simbolo, massima, minima,
  // probabilità di almeno 1 mm nel giorno, voto (8–20, da 1 a 10), vento e raffiche massimi 8–20 con la provenienza
  // (dal 7/12/2026; null se il vento non è arrivato); migliore = il posto col voto più alto
  // (solo se non sono tutti pari). Restituisce {posti, giorni:[{rel, data, celle:[…]}], errori} oppure {pochi: true} con meno di 2 posti.
  async function tabella() {
    const posti = luoghi();
    if (posti.length < 2) return { pochi: true, posti, MAX };
    const errori = [];
    const ris = await MR.meteo.perPunti(posti, msg => errori.push(msg), { vento: true });
    const colonne = posti.map(l => ris.get(l) || null);
    const primo = colonne.find(Boolean);
    const giorni = primo ? primo.r.giorni.filter(g => g.rel >= 0 && g.rel <= 7) : [];
    return {
      posti, errori, MAX,
      giorni: giorni.map(g => {
        const celle = colonne.map(m => { const x = m ? m.r.giorni.find(y => y.data === g.data) : null;
          return x ? { simbolo: x.simbolo || x.giornata.simbolo, tmax: x.tmax, tmin: x.tmin, prob: x.prob1mm ?? x.giornata.prob, voto: x.giornata.voto, motivi: x.giornata.motivi || null,
            vento: x.vento ? x.vento.vMax : null, raffiche: x.vento ? x.vento.rMax : null, dir: x.vento ? x.vento.dir : null, ventoInQuota: x.vento ? x.vento.inQuota : null } : null; });
        const voti = celle.map(c => (c && c.voto) || 0), top = Math.max(...voti);
        const pari = voti.filter(v => v === top).length === voti.length;
        celle.forEach((c, i) => { if (c) c.migliore = !pari && top > 0 && voti[i] === top; });
        return { rel: g.rel, data: g.data, celle };
      }),
    };
  }

  return { contiene, cambia, luoghi, svuota, paesi, tabella, MAX };
})();
