// ============================================================
// cancel.js — Cancellazione delle prenotazioni
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { showToast, giornoVicino } from './utils.js';
import { closeModal, conferma } from './finestre.js';
import { deleteBooking, adminDeleteBooking } from './api.js';
import { updateBookingDots } from './calendar.js';
import { renderSlots } from './slots.js';

const quando = p => giornoVicino(p.date) + ' alle ' + p.time + ', ' + FIELDS[p.field].label.toLowerCase();

function cancellata(testo) {
  closeModal();
  showToast(testo);
  updateBookingDots();
  renderSlots();
  if (state.vista === 'partite') import('./partite.js').then(m => m.renderPartite());
}

// La può cancellare chiunque giochi: chi lo fa deve sapere che vale per tutti
export async function cancellaMia(p) {
  const effetto = p.names.length > 1 ? '. Salta per tutti i giocatori, non solo per te, e l\'orario torna libero.' : '. L\'orario torna libero per gli altri.';
  if (!await conferma({ titolo: 'Cancellare la prenotazione?', testo: quando(p) + effetto, si: 'Cancella', no: 'Tienila', pericolo: true })) return;
  try {
    const fatto = await deleteBooking(p.id, state.loggedUser.accessToken);
    if (fatto === undefined) return;
    cancellata(fatto ? 'Prenotazione cancellata' : 'Questa prenotazione non c\'è più: era già stata cancellata.');
  } catch (e) {
    showToast(e instanceof TypeError ? 'Connessione assente: la prenotazione c\'è ancora. Riprova.' : e.message);
  }
}

export async function cancellaDaAdmin(p) {
  if (!await conferma({ titolo: 'Cancellare questa prenotazione?', testo: quando(p) + '. Prenotata da ' + p.prenotato_da + '.', si: 'Cancella', no: 'Tienila', pericolo: true })) return;
  const ok = await adminDeleteBooking(p.id, state.loggedUser && state.loggedUser.accessToken).catch(() => false);
  if (ok) cancellata('Prenotazione cancellata'); else showToast('Non riesco a cancellare la prenotazione. Riprova.');
}
