// Meteo-Radar v2: la nuova pagina non usa il funzionamento senza rete della versione 38.
// Questo file sostituisce il vecchio service worker sui telefoni che l'avevano installato:
// cancella le copie salvate della vecchia pagina, si toglie di mezzo e ricarica le schede aperte,
// così da quel momento arriva sempre la pagina nuova. I dati meteo salvati dalla pagina non si toccano.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const nomi = await caches.keys();
    await Promise.all(nomi.filter(n => n.startsWith('mr-')).map(n => caches.delete(n)));
    await self.registration.unregister();
    const schede = await self.clients.matchAll({ type: 'window' });
    schede.forEach(c => c.navigate(c.url));
  })());
});
