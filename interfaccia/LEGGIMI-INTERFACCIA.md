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
- **Radar** (7/12 sera): mappa animata da ieri (−24 h, ogni 30 minuti) a domani (+24 h, ogni ora) con Play/Pausa,
  passo avanti e indietro, "Adesso" e cursore; livelli Pioggia, Nuvole, Fulmini e temporali.
  Prima di "adesso" è MISURATO (EUMETSAT EUMETView: pioggia stimata dal satellite H SAF H40B, infrarosso MTG FCI,
  fulmini del Lightning Imager; dati Core, CC BY 4.0). Dopo "adesso" è PREVISTO: griglia di circa 160–200 punti
  Open-Meteo sull'area della mappa (pioggia, nuvolosità, codice tempo ≥ 95 = temporale), scaricata solo quando
  si va oltre "adesso", con il contatore della quota del motore, valida un'ora ("aggiorna per quest'area" per un'altra zona).
  Stessa scala di colori della pioggia per misurato e previsto. Mappa Leaflet 1.9.4 (caricata solo in questa vista) su OpenStreetMap in grigio.
  Il codice sta in `interfaccia/radar.js` (unico punto dove l'interfaccia chiede dati, sempre tramite `MR.meteo.richiesta`).
  Radar della Protezione Civile (7/12 notte): le tessere WMTS arrivano quasi incolori, quindi si legge il file vero
  (GeoTIFF SRI, mm/h, 1 km, −9999 = fuori copertura) tramite il **ponte** Cloudflare (`ponte-radar/`, vedi il suo LEGGIMI):
  `interfaccia/radar-dpc.js` lo decodifica (LZW), lo riproietta (Trasversa di Mercatore 12,5°E/42°N → Web Mercator) e lo
  colora con la stessa scala. Si attiva quando `PONTE_RADAR` in radar.js ha un indirizzo; la legenda permette di scegliere
  "Radar Protezione Civile" o "Satellite EUMETSAT" (la scelta resta salvata). Fonte citata: © Dipartimento della Protezione Civile, CC BY 4.0.
  Migliorie (7/12 notte): velocità del Play (lenta/normale/veloce, salvata); preferiti sulla mappa come stelle con nome
  (dallo zoom 7) e scheda nel fumetto, chip "Preferiti" e menu "Vai a"; la previsione propone "più dettaglio" quando si
  ingrandisce (punti fino a 0,05°) o "previsione per quest'area" quando ci si sposta; indicatore "carico…" sull'ora e tacche
  sulla linea del tempo per le ore già scaricate.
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

- **Migliorie del 7/12 sera** (senza toccare il motore):
  - umidità relativa nella tabella "ora per ora" (riga e dettaglio al passaggio del mouse; il dato c'era già nel motore, campo UR);
  - soglie personali della finestra di bel tempo: "Cambia soglie" nel riquadro della scheda (pioggia, temporali, vento,
    visibilità; salvate nel browser, chiave mr-soglie-finestra). L'interfaccia cambia MR.previsione.SOGLIE_FINESTRA e ricalcola
    le finestre dei giorni dai dati orari (MR.previsione.finestreGiorno), quindi vale anche per le schede già in memoria;
  - icone nuove (monte del logo + onde radar su petrolio): icona-192/512, maskable, apple-touch, favicon.svg e 32 px;
    sorgente in icone/sorgente/ (node rendi.js con Playwright);
  - accessibilità: link "Salta al contenuto", fuoco sul contenuto e titolo della pagina a ogni cambio di vista, tabelle che
    scorrono raggiungibili da tastiera, regioni della mappa come pulsanti, Play con nome coerente al testo, dialogo soglie
    con fuoco intrappolato ed Esc, mappa Radar più bassa sul telefono per vedere il cursore del tempo.

- **Correzioni del 7/12 sera (segnalate da Luca)**: l'elenco dei posti della ricerca in Pianifica era tagliato dal riquadro
  del titolo (overflow nascosto), ora si vede; il voto si scrive "7/10" ovunque (tolta la barra a quadratini); nell'ora per
  ora un tocco sul telefono mostra il dettaglio dell'ora; confronto un po' più stretto sul telefono.

## Verifiche fatte
- Prove automatiche in un browser senza rete, con dati Open-Meteo simulati: desktop 1280 px e telefono 390 px,
  ricerca, scheda (oggi, domani, giornaliero, passato), preferiti, errore di rete. Nessun errore di script.
- Prova con dati veri il 7/12 sul PC (browser integrato, server locale): Punta Penia e Bormio, scheda di oggi e dopodomani,
  preferiti nella home, collegamenti interni, vista telefono.
- Vista Radar provata il 7/12 sera sul PC con dati veri (browser integrato, desktop e telefono 375 px): immagini EUMETSAT
  del passato, Play, previsione su griglia (192 chiamate). Non ancora visti: un temporale vero (dicembre) e i colori della pioggia forte.
- Radar Protezione Civile (7/12 notte): lettura del file vero provata nel browser integrato (1200×1400, valori 0–2,5 mm/h,
  −9999 fuori copertura, 80 ms per immagine); proiezione confrontata con la libreria PROJ (differenza < 0,1 m).
  Ponte provato solo con dati simulati (Node: permessi CORS, controllo dell'ora, copia in memoria) e app provata con un
  ponte finto (Playwright, 1280 e 390 px): pioggia nel punto giusto, scelta della fonte, Vai a, velocità, più dettaglio.
  Ponte attivato il 7/12 alle 20:30 (meteo-radar-ponte.luca-possenti.workers.dev): /ultimo e /sri rispondono, l'ora sbagliata
  dà 400; dall'app sul PC (localhost:8766) l'immagine del radar arriva e si disegna (pioggia vera al Sud alle 20:00).
- Prove automatiche del 7/12 su Preferiti, Confronto e Mappa con dati simulati (1280 e 390 px): rinomina, togli e annulla,
  i tre dialoghi, aggiungi meta, cambio giorno/fascia/valore sulla mappa, clic su regione. Nessun errore di script.
  I dati simulati sono uguali dappertutto: colori e classifiche vanno guardati con dati veri.
- Accessibilità 7/12 sera: axe-core 4.14 (WCAG 2.2 AA + buone pratiche) su Pianifica, Scheda, dialogo soglie, Confronto,
  Preferiti, Mappa e Radar a 1280 e 390 px con dati simulati: 0 problemi dopo le correzioni (prima: 6 tipi). Prova solo
  tastiera sulla scheda: ordine logico, anello di fuoco su ogni elemento. Non provati: lettori di schermo veri (NVDA, VoiceOver).

## Voto più preciso e temporali (7/12/2026 sera, modifica al motore con OK di Luca)
- Voto bel tempo (motore/previsione.js, `valuta(s)` → `{voto, motivi}`): parte da 10 e toglie punti per
  nuvole (−1/−2/−4 sopra 20/40/75%), pioggia (−2/−4/−6, solo con probabilità ≥30%), nebbia (−2) come prima, e in più
  temporali (rischio massimo da 20/40%: −1/−2), vento medio (da 10/30/50/70 km/h: −1/−2/−3/−4; sotto 10 niente, scelta di Luca;
  nei posti esposti è il vento in quota), raffiche (da 60 km/h: −1, non nei posti esposti), percepita minima (sotto −15/−25°: −1/−2).
  Soglie in `MR.previsione.SOGLIE_VOTO`. Un dato che manca non toglie punti.
- Vista leggera (mappa, confronto, preferiti): il voto della giornata usa il vento del giorno (`conVento` in meteo.js);
  percepita stimata con `ventoFreddo(minima 8–20, vento massimo)`. La mappa ora scarica anche il vento (1 chiamata in più
  per punto, ~20 l'ora per l'Italia). Le fasce (mattina, pomeriggio…) della mappa restano senza vento.
- Il motivo del voto si vede sotto il voto: scheda ("−2 vento · −1 freddo"), confronto e mappa (i 2 motivi più pesanti),
  preferiti (al passaggio del mouse), striscia dei giorni (solo per lettori di schermo).
- Temporali: dal 60% "■ allarme" (prima al massimo "△ attenzione"), anche nell'ora per ora, confronto e preferiti.
- Finestra di bel tempo solo tra alba e tramonto (`MR.scheda.ricalcolaFinestre`, usa le ore di luce del posto):
  prima mostrava anche "00–14" o "anche 19–24". Un'ora di buio non è "in finestra"; la finestra che finisce al tramonto dice "poi buio".
- Backup dei file del motore prima della modifica: meteo-radar 2\backup-motore-2026-12-07-voto\.
- Prove: dati simulati (temporali dalle 14 a Bormio: allarme, finestra 08–14, voto 1/10 con motivi) e axe 0 problemi su 7 viste;
  dati veri nel browser integrato (mappa Italia oggi/domani/giovedì, scheda Punta Penia: oggi 8/10 "−1 vento · −1 freddo").
  Temporali veri non provati (dicembre).
- Striscia dei giorni della scheda (7/12/2026 sera, richiesta di Luca): ogni tessera mostra massima e minima invece del voto
  (il voto resta in testa alla scheda e, per i lettori di schermo, nel testo della tessera). Tutte le 12 tessere stanno nella
  larghezza, senza barra di scorrimento: una fila sopra gli 880 px di spazio, due file da 6 sotto (container query su `.daysw`;
  lì si nascondono "ora per ora"/"giornaliero"). Provato a 1280, 1024, 800, 390 e 320 px; axe 0 problemi.
