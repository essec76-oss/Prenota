// ============================================================
// events.js — Tutti gli event listener dell'app
// ============================================================

import { state } from './state.js';
import { copiaLink, closeModal, showToast } from './utils.js';
import { handleLogin, handleLogout, alRientro } from './auth.js';
import { switchField } from './ui.js';
import { goPrevMonth, goNextMonth, setupCalendarSwipe, updateBookingDots, renderCalendar, spostaGiorno } from './calendar.js';
import { renderSlots } from './slots.js';
import { mostraFormRichiestaContatto } from './richieste-contatto.js';

export function setupEventListeners() {
  // ---------- QR CODE ----------
  const qrImg = document.getElementById('login-qr-code');
  if (qrImg) {
    const link = window.location.href;
    qrImg.src = 'https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=' + encodeURIComponent(link);
  }

  // ---------- LOGIN ----------
  const loginBox = document.getElementById('login-box');
  if (loginBox) {
    loginBox.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!document.getElementById('login-btn').disabled) handleLogin();
    });
  }

  // ---------- RITORNO SULLA PAGINA ----------
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) alRientro();
  });

  // ---------- LOGOUT ----------
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);

  // ---------- COPIA LINK ----------
  const copyBtn = document.getElementById('login-copy-link-btn');
  if (copyBtn) copyBtn.addEventListener('click', copiaLink);

  // ---------- TABS TENNIS/PADEL ----------
  const tabTennis = document.getElementById('tab-tennis');
  const tabPadel = document.getElementById('tab-padel');
  if (tabTennis) tabTennis.addEventListener('click', function () { switchField('tennis'); });
  if (tabPadel) tabPadel.addEventListener('click', function () { switchField('padel'); });

  // ---------- MESE PRECEDENTE / SUCCESSIVO ----------
  const prevBtn = document.getElementById('prev-month');
  const nextBtn = document.getElementById('next-month');
  if (prevBtn) prevBtn.addEventListener('click', goPrevMonth);
  if (nextBtn) nextBtn.addEventListener('click', goNextMonth);

  // ---------- GIORNO PRECEDENTE / SUCCESSIVO ----------
  document.getElementById('prev-day').addEventListener('click', () => spostaGiorno(-1));
  document.getElementById('next-day').addEventListener('click', () => spostaGiorno(1));

  // ---------- TASTIERA (PC): Invio conferma, Esc chiude la finestra aperta ----------
  document.addEventListener('keydown', function (e) {
    const finestra = document.getElementById('overlay');
    if (e.key === 'Escape') {
      const chiudi = document.getElementById('rd-indietro') || (finestra && finestra.querySelector('.btn-cancel'));
      if (chiudi) chiudi.click();
    } else if (e.key === 'Enter' && finestra && e.target.matches('.name-field > input')) {
      const conferma = finestra.querySelector('.modal-actions .btn-confirm');
      if (conferma && !conferma.disabled) conferma.click();
    }
  });

  // ---------- ERRORI NELLE FINESTRE: portali in vista, sopra i pulsanti fissi ----------
  new MutationObserver(cambi => cambi.forEach(c => {
    if (c.target.classList.contains('form-error') && c.target.textContent) c.target.scrollIntoView({ block: 'nearest' });
  })).observe(document.getElementById('modal-root'), { childList: true, subtree: true });

  // ---------- SWIPE CALENDARIO ----------
  setupCalendarSwipe();

  // ---------- CLEAN BTN ----------
  const cleanBtn = document.getElementById('clean-btn');
  if (cleanBtn) {
    cleanBtn.addEventListener('click', async function () {
      if (!state.loggedUser || !state.loggedUser.is_admin || !state.loggedUser.accessToken) {
        showToast('🔑 La pulizia delle prenotazioni richiede sessione admin attiva.');
        return;
      }
      const { deleteOldBookings } = await import('./api.js');
      const { dateKey } = await import('./utils.js');
      const cutoffDateObj = new Date();
      cutoffDateObj.setDate(cutoffDateObj.getDate() - 7);
      const cutoffDate = dateKey(cutoffDateObj);
      await deleteOldBookings(cutoffDate, state.loggedUser.accessToken);
      showToast('🧹 Prenotazioni vecchie cancellate!');
      updateBookingDots();
      renderSlots();
    });
  }

  // ---------- RICHIESTA CONTATTO ----------
  const richiestaLink = document.getElementById('link-richiesta-contatto');
  if (richiestaLink) {
    richiestaLink.addEventListener('click', function (e) {
      e.preventDefault();
      mostraFormRichiestaContatto(null);
    });
  }
}

export function updateCleanBtnVisibility() {
  const btn = document.getElementById('clean-btn');
  if (btn) btn.style.display = (state.loggedUser && state.loggedUser.is_admin) ? 'inline-block' : 'none';
}
