# Ponte radar (Cloudflare Worker)

Serve a mostrare nella vista **Radar** la pioggia misurata dal **radar della Protezione Civile** (prodotto SRI, mm/h, ogni 5 minuti, ultimi 30 giorni).
Senza il ponte la vista funziona lo stesso con la pioggia stimata dal satellite EUMETSAT.

**Stato:** attivo dal 7/12/2026 su `https://meteo-radar-ponte.luca-possenti.workers.dev` (account Cloudflare di Luca, piano gratuito), già scritto in `interfaccia/radar.js` (`PONTE_RADAR`). Per cambiare il codice: dashboard Cloudflare → Workers & Pages → meteo-radar-ponte → Edit code → incolla `worker.js` → Deploy.

## Perché serve
Il servizio della Protezione Civile consegna i file del radar da un deposito che non permette al browser di leggerli da un altro sito (manca il permesso "CORS").
Il ponte è un piccolo programma (`worker.js`) che gira gratis sui server di Cloudflare: scarica il file per conto dell'app e lo ripassa con il permesso giusto, solo verso `lucapossenti86.github.io` e `localhost:8766`.

## Costi
**Nessuno.** Il piano gratuito di Cloudflare Workers comprende 100.000 richieste al giorno; una serata di uso dell'app ne fa qualche centinaio.
Non serve la carta di credito: **se durante la registrazione Cloudflare la chiede, fermati**.

## Come attivarlo (circa 10 minuti, una volta sola)
1. Vai su https://dash.cloudflare.com/sign-up e crea l'account (mail e password tue). Conferma la mail.
2. Nel menu a sinistra apri **Compute (Workers)** → **Workers & Pages** (il nome della voce può variare di poco).
3. Premi **Create** → **Start with Hello World!** (oppure "Create Worker").
4. Come nome scrivi `meteo-radar-ponte` e premi **Deploy**.
   La prima volta Cloudflare ti fa scegliere il tuo sottodominio `….workers.dev`: va bene qualunque nome.
5. Premi **Edit code**, cancella tutto il testo che c'è, incolla tutto il contenuto di `worker.js` e premi **Deploy**.
6. Prova: apri nel browser `https://meteo-radar-ponte.<tuo-sottodominio>.workers.dev/ultimo`.
   Deve comparire una riga come `{"time":1796669100000}`.
7. Manda l'indirizzo (senza `/ultimo`) a Claude: lo inserisce in `interfaccia/radar.js` (costante `PONTE_RADAR`) e pubblica.

Per provarlo prima di pubblicare, nella console del browser sull'app:
`localStorage.setItem('mr-ponte-radar', 'https://meteo-radar-ponte.<tuo-sottodominio>.workers.dev')` e ricarica.

## Indirizzi del ponte
- `GET /ultimo` → `{"time": <ms UTC>}` ora dell'ultima immagine radar.
- `GET /sri?t=<ms UTC>` → file GeoTIFF della pioggia (1200×1400 pixel da 1 km, mm/h, −9999 = fuori copertura). L'ora deve essere multipla di 5 minuti, negli ultimi 30 giorni.

## Note
- Le immagini passate sono marcate come "non cambiano più" (7 giorni): il browser le ritrova senza riscaricarle.
  Sul dominio gratuito `workers.dev` la copia condivisa su Cloudflare potrebbe non essere attiva: in quel caso ogni immagine nuova è una richiesta alla Protezione Civile (per un uso personale sono poche).
- Dati: © Dipartimento della Protezione Civile, licenza CC BY 4.0 (note legali del sito protezionecivile.gov.it). L'app cita la fonte sotto la mappa.
- Copertura: Italia e mari vicini. Le valli interne di Svizzera e Austria restano scoperte: lì usa "Satellite EUMETSAT".
