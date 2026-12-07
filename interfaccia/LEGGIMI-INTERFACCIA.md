# Meteo-Radar · interfaccia (prima versione collegata al motore, 7/12/2026)

## Come aprirla
- Pubblicata: https://lucapossenti86.github.io/meteo-radar/ (GitHub Pages, ramo main).
- Sul PC: doppio clic su `interfaccia\avvia-interfaccia.bat`. Si apre una finestra nera con il server locale
  e il browser va su http://localhost:8766/ (per chiudere: chiudi la finestra nera).

Serve il server locale perché il motore carica i file di `dati\` mentre lavora. Con il doppio clic su `index.html` il browser lo blocca.
In alternativa, da un terminale nella cartella `meteo-radar 2`: `python -m http.server 8766`.

## Cosa c'è
- **Pianifica**: ricerca mentre scrivi (elenchi locali, GeoNames, Open-Meteo per l'estero, OpenStreetMap solo col pulsante),
  le tue mete per i prossimi 4 giorni (2 sul telefono), le schede aperte di recente, il contatore della quota.
- **Scheda**:
  - intestazione con quota, tipo, ora dell'aggiornamento, modelli e famiglie; pulsanti Preferiti e Confronta;
  - i 12 giorni (−4…+7);
  - oggi e i due giorni dopo hanno la sintesi a 6 fattori (finestra di bel tempo, temporali con ora d'inizio,
    vento, zero termico, percepita, valanghe), il profilo di quota e la timeline ora per ora con grafici e dettaglio al passaggio del mouse;
  - i giorni dopo hanno solo i valori giornalieri; i giorni passati mostrano ricostruzione e stazione;
  - dettaglio per esperti: famiglie di modelli, correzione, altri valori, valanghe, stazione vicina, com'è andata;
  - fonti e ora sempre visibili; avviso fisso nei posti di montagna.
- Stati: caricamento, errore con "Riprova", quota quasi finita, dati vecchi senza rete, dati arrivati solo in parte.
- **Preferiti** (aggiornato il 7/12): elenco con oggi e domani, ordine con ▲▼, Rinomina (il nome originale resta sotto),
  Togli con "Annulla" per 8 secondi, "Porta sul telefono" (link), Esporta (file `meteo-radar-preferiti.json` o testo da copiare),
  Importa (file o testo incollato, senza doppioni), promemoria se non esporti da tempo.
- **Confronto** (7/12): fino a 4 mete, oggi e 7 giorni; voto, temperature, pioggia, temporali (oggi–dopodomani dalle fasce),
  vento più forte del giorno con direzione e livello; riquadro scuro sulla meta migliore di ogni giorno (a parità nessuno);
  "+ Aggiungi meta" con ricerca sopra la tabella; × per togliere.
- **Mappa** (7/12): 20 regioni con i confini ISTAT, valore del capoluogo nel cerchio (numero + colore);
  giorno (ieri…+7), fascia (solo fino a dopodomani), voto / temperatura / pioggia (mm per i giorni passati);
  pannello della regione con i primi 10 luoghi per importanza (o dal voto più alto) e classifica delle prime 8 regioni.
  La prima apertura costa circa 3,5 chiamate per capoluogo (circa 70), poi vale un'ora.

## File
- `index.html` (nella cartella principale, non qui): carica dati e motore nell'ordine di `motore/avvio.js`, poi `interfaccia/app.js`.
- `interfaccia/index.html`: rimanda alla pagina principale tenendo l'ancora (vecchi link `…/interfaccia/#…`).
- `sw.js` (cartella principale): toglie dai telefoni il vecchio funzionamento senza rete della versione 38.
- `app.js`: solo disegno, nessun calcolo meteo.
- `app.css`, `tokens.css`: stile dell'alta fedeltà approvata (direzione C).
- Le schede aperte di recente stanno in `localStorage` (`mr_ui_recenti`). Preferiti e confronto usano le chiavi del motore.

## Scelte da sapere
- Nei posti esposti non si mostrano le raffiche: quelle a 10 m sono più deboli del vento in quota (come nella vista leggera).
- Il profilo di quota mostra il posto e lo zero termico. La sagoma della montagna è generica.
- I temporali nelle "tue mete" vengono dalla fascia (mattina o pomeriggio) con più modelli che li vedono:
  dal 20% "possibili", dal 40% "probabili".

## Verifiche fatte
- Prove automatiche in un browser senza rete, con dati Open-Meteo simulati: desktop 1280 px e telefono 390 px,
  ricerca, scheda (oggi, domani, giornaliero, passato), preferiti, errore di rete. Nessun errore di script.
- Prova con dati veri il 7/12 sul PC (browser integrato, server locale): Punta Penia e Bormio, scheda di oggi e dopodomani,
  preferiti nella home, collegamenti interni, vista telefono.
- Prove automatiche del 7/12 su Preferiti, Confronto e Mappa con dati simulati (1280 e 390 px): rinomina, togli e annulla,
  i tre dialoghi, aggiungi meta, cambio giorno/fascia/valore sulla mappa, clic su regione. Nessun errore di script.
  I dati simulati sono uguali dappertutto: colori e classifiche vanno guardati con dati veri.
