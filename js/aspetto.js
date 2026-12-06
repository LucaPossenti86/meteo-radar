// Meteo Radar — solo aspetto (nessun calcolo, nessun dato, nessuna memoria salvata).
// 1) "Colora le regioni per": pulsanti a pillola che comandano la tendina #colore (che resta la sola fonte del valore).
// 2) "☆ Preferiti" in alto: mostra o nasconde la fila dei preferiti (sul telefono parte nascosta, per lasciare spazio alla mappa).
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

  document.addEventListener('DOMContentLoaded', () => { pulsantiColore(); pulsantePreferiti(); });
})();
