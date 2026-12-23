// ============================================================
// cancel.js — Cancellazione delle prenotazioni
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { showToast, giornoVicino } from './utils.js';
import { apriFinestra, closeModal, conferma } from './finestre.js';
import { deleteBooking, adminDeleteBooking, fetchOwnCode } from './api.js';
import { updateBookingDots } from './calendar.js';
import { renderSlots } from './slots.js';

const quando = p => giornoVicino(p.date) + ' alle ' + p.time + ', ' + FIELDS[p.field].label.toLowerCase();

function cancellata() {
  closeModal();
  showToast('Prenotazione cancellata');
  updateBookingDots();
  renderSlots();
  if (state.vista === 'partite') import('./partite.js').then(m => m.renderPartite());
}

// Chi ha prenotato non deve ricopiare il codice: lo recupera l'app
export async function cancellaMia(p) {
  if (!await conferma({ titolo: 'Cancellare la prenotazione?', testo: quando(p) + '. L\'orario torna libero per gli altri.', si: 'Cancella', no: 'Tienila', pericolo: true })) return;
  try {
    const mio = await fetchOwnCode(p.id, state.loggedUser.codice, state.loggedUser.accessToken);
    if (!mio.ok || !mio.data.success) throw new Error(mio.data.error || 'Non riesco a cancellare la prenotazione');
    const { ok, data } = await deleteBooking(p.id, mio.data.code);
    if (!ok || !data.success) throw new Error(data.error || 'Non riesco a cancellare la prenotazione');
    cancellata();
  } catch (e) {
    showToast(e instanceof TypeError ? 'Connessione assente: la prenotazione c\'è ancora. Riprova.' : e.message);
  }
}

export async function cancellaDaAdmin(p) {
  if (!await conferma({ titolo: 'Cancellare questa prenotazione?', testo: quando(p) + '. Prenotata da ' + p.prenotato_da + '.', si: 'Cancella', no: 'Tienila', pericolo: true })) return;
  const ok = await adminDeleteBooking(p.id, state.loggedUser && state.loggedUser.accessToken).catch(() => false);
  if (ok) cancellata(); else showToast('Non riesco a cancellare la prenotazione. Riprova.');
}

// Prenotazione di un altro: serve il codice a 4 cifre che ha ricevuto chi ha prenotato
export function openCancelModal(p) {
  const foglio = apriFinestra(`
    <h2 id="cancel-title">Cancella con il codice</h2>
    <p class="meta">${quando(p)}</p>
    <div class="name-field">
      <label for="cancel-code">Codice a 4 cifre di chi ha prenotato</label>
      <input id="cancel-code" class="codice-campo" type="text" inputmode="numeric" maxlength="4" autocomplete="off">
    </div>
    <div class="form-error" id="form-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm btn-pericolo" id="btn-confirm">Cancella prenotazione</button></div>
  `, { classe: 'del-' + p.field });
  foglio.querySelector('#btn-confirm').addEventListener('click', () => doCancelBooking(p));
  document.getElementById('cancel-code').focus();
}

async function doCancelBooking(p) {
  const errorEl = document.getElementById('form-error');
  const typedCode = document.getElementById('cancel-code').value.trim();
  if (!/^\d{4}$/.test(typedCode)) {
    errorEl.textContent = 'Il codice ha 4 cifre.';
    return;
  }

  const confirmBtn = document.getElementById('btn-confirm');
  confirmBtn.disabled = true;
  confirmBtn.textContent = 'Cancello…';

  let esito;
  try { esito = await deleteBooking(p.id, typedCode); }
  catch (e) { esito = { ok: false, data: { error: 'Connessione assente. Riprova.' } }; }
  const { ok, status, data } = esito;

  if (!ok || !data.success) {
    errorEl.textContent = status === 403 ? 'Codice sbagliato. Riprova.'
      : status === 404 ? 'Questa prenotazione non c\'è più: forse è già stata cancellata.'
      : data.error || 'Non riesco a cancellare la prenotazione. Riprova.';
    confirmBtn.disabled = false;
    confirmBtn.textContent = 'Cancella prenotazione';
    return;
  }
  cancellata();
}
