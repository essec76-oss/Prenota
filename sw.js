// ============================================================
// sw.js — Riceve gli avvisi, anche ad app chiusa
// ============================================================
// Si installa solo sui dispositivi di chi accende gli avvisi in Gestione.
// Non tocca le pagine e non conserva niente.
// ============================================================

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('push', e => {
  const { titolo, testo, tag } = e.data.json();
  // Con lo stesso tag un avviso nuovo prende il posto del vecchio, ma suona di nuovo
  e.waitUntil(self.registration.showNotification(titolo, {
    body: testo, tag, renotify: true, lang: 'it', icon: 'icone/icona-192.png', badge: 'icone/avviso.png'
  }));
});

// Toccando l'avviso si va alle richieste; se l'app è chiusa si apre (main.js legge l'indirizzo).
// Quello su una tessera fatta dal direttivo dice già tutto: apre solo l'app
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const richieste = !e.notification.tag.startsWith('tessera');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([aperta]) => {
    if (!aperta) return self.clients.openWindow(richieste ? '/?vista=richieste' : '/');
    if (richieste) aperta.postMessage('richieste');
    return aperta.focus();
  }));
});
