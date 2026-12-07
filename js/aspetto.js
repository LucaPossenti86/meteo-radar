// Meteo Radar — solo aspetto (nessun calcolo, nessun dato, nessuna memoria salvata).
// 1) "Colora le regioni per": pulsanti a pillola che comandano la tendina #colore (che resta la sola fonte del valore).
// 2) "☆ Preferiti" in alto: mostra o nasconde la fila dei preferiti (sul telefono parte nascosta, per lasciare spazio alla mappa).
// 3) Ricerca: ✕ per svuotare il campo; con le frecce il risultato scelto resta sempre in vista.
// 4) Pannelli (scheda, preferiti, confronto, info): ✕ in alto a destra e tasto Esc chiudono come «‹ Torna».
// 5) Tre disposizioni della pagina (Cartografia, Editoriale, Cockpit) con un clic o i tasti 1, 2, 3.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);

  function pulsantiColore() {
    const sel = $('colore'), box = $('colore-scelta');
    if (!sel || !box) return;
    const bottoni = [...sel.options].map(o => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = o.textContent;
      b.dataset.valore = o.value;
      b.addEventListener('click', () => {
        if (sel.disabled || sel.value === o.value) return;
        sel.value = o.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        allinea();
      });
      box.appendChild(b);
      return b;
    });
    function allinea() {
      bottoni.forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.valore === sel.value));
        b.disabled = sel.disabled;
      });
      document.body.classList.toggle('comandi-spenti', sel.disabled);
    }
    sel.addEventListener('change', allinea);
    // la mappa accende e spegne la tendina (livello Mondo): i pulsanti la seguono
    new MutationObserver(allinea).observe(sel, { attributes: true, attributeFilter: ['disabled'] });
    allinea();
  }

  function pulsantePreferiti() {
    const b = $('pref-mostra');
    if (!b) return;
    const telefono = window.matchMedia('(max-width: 767px)');
    let scelta = null; // null = come da schermo (PC: visibili, telefono: nascosti)
    const visibili = () => (scelta === null ? !telefono.matches : scelta);
    function applica() {
      const v = visibili();
      document.body.classList.toggle('pref-visibili', v);
      b.setAttribute('aria-pressed', String(v));
    }
    b.addEventListener('click', () => { scelta = !visibili(); applica(); });
    if (telefono.addEventListener) telefono.addEventListener('change', applica);
    applica();
  }

  // ✕ nella ricerca: compare quando c'è del testo; svuota il campo e chiude l'elenco (come cancellare a mano)
  function svuotaRicerca() {
    const campo = $('cerca'), x = $('cerca-svuota'), box = $('risultati');
    if (!campo || !x) return;
    const allinea = () => { x.hidden = !campo.value || campo.disabled; };
    campo.addEventListener('input', allinea);
    campo.addEventListener('keyup', allinea);
    campo.addEventListener('blur', allinea); // scelto un risultato, il campo si svuota e il ✕ sparisce
    if (box) new MutationObserver(allinea).observe(box, { attributes: true, attributeFilter: ['hidden'] });
    // tocco o clic sul ✕: il campo non perde il fuoco, così si riscrive subito
    x.addEventListener('pointerdown', e => e.preventDefault());
    x.addEventListener('click', e => {
      e.preventDefault();
      campo.value = '';
      campo.dispatchEvent(new Event('input', { bubbles: true }));
      if (box) { box.hidden = true; box.innerHTML = ''; }
      allinea();
      campo.focus();
    });
    // con ↑ e ↓ il risultato scelto resta dentro l'elenco visibile (la scelta la fa js/ricerca.js)
    campo.addEventListener('keydown', e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      requestAnimationFrame(() => {
        const s = box && box.querySelector('[aria-selected="true"]');
        if (s) s.scrollIntoView({ block: 'nearest' });
      });
    });
    allinea();
  }

  // ✕ in testa ai pannelli che hanno «‹ Torna»: lo stesso comando, più facile da trovare
  function chiudiPannelli() {
    const p = $('pannello');
    if (!p) return;
    const torna = () => { const t = $('torna'); if (t) t.click(); };
    const metti = () => {
      const testa = p.querySelector('.scheda-testa');
      if (!testa || testa.querySelector('.chiudi-x') || !$('torna')) return;
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'quadrato piccolo chiudi-x';
      x.setAttribute('aria-label', 'Chiudi (Esc)');
      x.title = 'Chiudi (Esc)';
      x.textContent = '✕';
      x.addEventListener('click', torna);
      testa.appendChild(x);
    };
    new MutationObserver(metti).observe(p, { childList: true });
    metti();
    // Esc: chiude il pannello aperto (non mentre si scrive in un campo, e non se è aperta la finestra Fonti, che si chiude da sola)
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const f = $('fonti-finestra');
      try { if (f && f.matches(':popover-open')) return; } catch (er) { /* browser senza popover */ }
      if (document.querySelector('.leaflet-popup')) return; // prima si chiude la finestrella sulla mappa
      if (p.querySelector('.scheda-testa') && $('torna')) { e.preventDefault(); torna(); }
    });
  }

  // 5) Disposizione della pagina: Cartografia, Editoriale, Cockpit (un clic o i tasti 1, 2, 3).
  //    Cambia solo l'aspetto: data-layout su <body> e sul contenitore .corpo; tutto il resto lo fa il foglio di stile.
  //    La scelta si ricorda in questo browser (chiave a parte 'meteo_radar_layout': preferiti e confronto non si toccano).
  function disposizione() {
    const CHIAVE = 'meteo_radar_layout', TUTTE = ['cartografia', 'editoriale', 'cockpit'];
    const box = $('layout-scelta'), corpo = document.querySelector('.corpo');
    const bottoni = box ? [...box.querySelectorAll('[data-layout]')] : [];
    let attuale = null;
    function applica(v, salva) {
      if (!TUTTE.includes(v)) v = 'cartografia';
      const cambia = v !== attuale;
      attuale = v;
      document.body.dataset.layout = v;
      if (corpo) corpo.dataset.layout = v;
      bottoni.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.layout === v)));
      if (salva) try { localStorage.setItem(CHIAVE, v); } catch (e) { /* memoria piena o spenta */ }
      if (!cambia) return;
      // la mappa e i grafici si rimisurano subito (Leaflet e i grafici ascoltano il «resize» della finestra)
      const rimisura = () => window.dispatchEvent(new Event('resize'));
      requestAnimationFrame(() => { rimisura(); setTimeout(rimisura, 260); });
    }
    let salvata = null;
    try { salvata = localStorage.getItem(CHIAVE); } catch (e) { /* niente */ }
    applica(salvata || 'cartografia', false);
    bottoni.forEach(b => b.addEventListener('click', () => applica(b.dataset.layout, true)));
    // tasti 1, 2, 3: non mentre si scrive in un campo, e non con Ctrl, Alt o Cmd (scorciatoie del browser)
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const i = ['1', '2', '3'].indexOf(e.key);
      if (i < 0) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      applica(TUTTE[i], true);
    });
  }

  document.addEventListener('DOMContentLoaded', () => { disposizione(); pulsantiColore(); pulsantePreferiti(); svuotaRicerca(); chiudiPannelli(); });
})();
