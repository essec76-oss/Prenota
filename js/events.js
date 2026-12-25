// ============================================================
// events.js — Tutti gli event listener dell'app
// ============================================================

import { state } from './state.js';
import { LINK_APP, CLEANUP_DAYS } from './config.js';
import { condividi, copiaTesto, dateKey, segnaCasella, showToast } from './utils.js';
import { apriFinestra, conferma, richiediChiusura } from './finestre.js';
import { handleLogin, handleLogout, alRientro, apriAccesso, cambiaCodice, sessioneFinita } from './auth.js';
import { switchField } from './ui.js';
import { goPrevMonth, goNextMonth, setupCalendarSwipe, updateBookingDots, spostaGiorno, scegliGiorno, apriMese } from './calendar.js';
import { renderSlots } from './slots.js';
import { mostraFormRichiestaContatto } from './richieste-contatto.js';
import { setupViste, setupInstalla, vaiA } from './viste.js';

const al = (id, fn) => document.getElementById(id).addEventListener('click', fn);

export function setupEventListeners() {
  setupViste();
  setupInstalla();

  // ---------- ACCESSO ----------
  const loginBox = document.getElementById('login-box');
  const entra = () => { if (!document.getElementById('login-btn').disabled) handleLogin(); };
  loginBox.addEventListener('submit', e => { e.preventDefault(); entra(); });
  // Alla sesta cifra del PIN parte da sola
  const pin = document.getElementById('login-pin');
  pin.addEventListener('input', () => { segnaCasella(pin); if (/^\d{6}$/.test(pin.value)) entra(); });
  al('cambia-codice', cambiaCodice);
  al('avatar', () => { if (state.loggedUser) vaiA('profilo'); else apriAccesso(); });
  al('logout-btn', async () => {
    if (await conferma({ titolo: 'Vuoi uscire?', testo: 'Per prenotare dovrai rimettere il PIN.', si: 'Esci' })) handleLogout();
  });

  // ---------- RITORNO SULLA PAGINA ----------
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) alRientro();
  });
  window.addEventListener('sessione-finita', sessioneFinita);

  // ---------- CAMPO, MESE, GIORNO ----------
  al('tab-tennis', () => switchField('tennis'));
  al('tab-padel', () => switchField('padel'));
  al('apri-mese', () => { if (document.getElementById('apri-mese').getAttribute('aria-expanded') === 'true') scegliGiorno(state.selectedDate); else apriMese(true); });
  al('torna-oggi', () => scegliGiorno(dateKey(state.today)));
  al('prev-month', goPrevMonth);
  al('next-month', goNextMonth);
  al('prev-day', () => spostaGiorno(-1));
  al('next-day', () => spostaGiorno(1));
  setupCalendarSwipe();

  // ---------- PARTITE: le mie o tutte ----------
  document.getElementById('partite-scelta').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) import('./partite.js').then(m => m.scegliPartite(b.dataset.quali));
  });

  // ---------- TASTIERA (PC): Invio conferma, Esc chiude la finestra aperta ----------
  document.addEventListener('keydown', function (e) {
    const finestra = document.getElementById('overlay');
    if (e.key === 'Escape' && !('CloseWatcher' in window) && !document.querySelector('dialog[open]')) {
      richiediChiusura(); // dove c'è CloseWatcher ci pensa lui (finestre.js)
    } else if (e.key === 'Enter' && finestra && e.target.matches('.name-field > input')) {
      const btn = finestra.querySelector('.modal-actions .btn-confirm');
      if (btn && !btn.disabled) btn.click();
    }
  });

  // ---------- ERRORI NELLE FINESTRE: portali in vista, sopra i pulsanti fissi ----------
  new MutationObserver(cambi => cambi.forEach(c => {
    if (c.target.classList.contains('form-error') && c.target.textContent) c.target.scrollIntoView({ block: 'nearest' });
  })).observe(document.getElementById('modal-root'), { childList: true, subtree: true });

  // ---------- CIRCOLO ----------
  al('link-richiesta-contatto', () => mostraFormRichiestaContatto(null));
  al('profilo-contatto', () => mostraFormRichiestaContatto(null));
  al('riga-condividi', () => condividi({ title: 'Tennis Club Nulvi', text: 'Prenota i campi del Tennis Club Nulvi:', url: LINK_APP }, 'Link copiato'));
  al('riga-qr', () => {
    apriFinestra(`
      <h2>Inquadra e prenota</h2>
      <p class="meta">Con la fotocamera del telefono si apre l'app del circolo.</p>
      <img class="qr-image" src="qrcode.svg" alt="Codice QR dell'app" width="240" height="240">
      <button class="btn-cancel" id="copia-link">Copia il link</button>`, { larga: 420 });
    al('copia-link', async () => showToast(await copiaTesto(LINK_APP) ? 'Link copiato' : 'Copia non riuscita'));
  });
  const misure = campo => import('./misure.js').then(m => m.apriMisure(campo));
  al('misure-tennis', () => misure('tennis'));
  al('misure-padel', () => misure('padel'));

  // ---------- PULIZIA DELLE PRENOTAZIONI VECCHIE (admin) ----------
  al('clean-btn', async function () {
    if (!await conferma({ titolo: 'Cancellare le prenotazioni vecchie?', testo: 'Spariscono quelle passate da più di ' + CLEANUP_DAYS + ' giorni. Quelle future restano.', si: 'Cancella', pericolo: true })) return;
    const { deleteOldBookings } = await import('./api.js');
    const limite = new Date();
    limite.setDate(limite.getDate() - CLEANUP_DAYS);
    const ok = await deleteOldBookings(dateKey(limite), state.loggedUser.accessToken);
    showToast(ok ? 'Prenotazioni vecchie cancellate' : 'Non riesco a cancellarle. Riprova.');
    updateBookingDots();
    renderSlots();
  });
}
