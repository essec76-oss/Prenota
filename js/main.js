// ============================================================
// main.js — Entry point dell'applicazione
// ============================================================
// Importa tutti i moduli e avvia l'app quando il DOM è pronto.
// ============================================================

import { state } from './state.js';
import { showAuthUI, setAccent, switchField } from './ui.js';
import { renderDow, scegliGiorno, updateBookingDots } from './calendar.js';
import { primoGiornoUtile } from './slots.js';
import { prefillLastCodice, apriRichieste } from './auth.js';
import { setupEventListeners } from './events.js';
import { vaiA } from './viste.js';

// ---------- DISABILITA LOG DI DEBUG IN PRODUZIONE ----------
// (mantiene warn/error attivi per il debug)
(function silenceLogsInProduction() {
  const host = window.location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '';
  if (!isLocal) {
    const noop = () => {};
    console.log = noop;
  }
})();

// ---------- INIT ----------
document.addEventListener('DOMContentLoaded', function () {
  // Precompila il codice salvato
  prefillLastCodice();
  showAuthUI();
  setAccent(state.currentField);
  renderDow();
  setupEventListeners();

  // Si apre sugli orari di oggi (di domani, se per oggi è finita)
  scegliGiorno(primoGiornoUtile(), false);
  updateBookingDots();

  // Scorciatoie dell'icona sul telefono: /?campo=padel e /?vista=partite
  const richiesta = new URLSearchParams(window.location.search);
  if (richiesta.get('campo') === 'padel') switchField('padel');
  if (['partite', 'circolo', 'profilo'].includes(richiesta.get('vista'))) vaiA(richiesta.get('vista'));

  // Da un avviso (sw.js): con l'app chiusa arriva l'indirizzo, con l'app aperta un messaggio
  if (richiesta.get('vista') === 'richieste') apriRichieste();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'richieste') apriRichieste(); });
  }

  console.log('🚀 App avviata');
});
