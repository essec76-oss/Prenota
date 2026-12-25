// ============================================================
// cancel.js — Cancellazione delle prenotazioni
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { showToast, giornoVicino } from './utils.js';
import { closeModal, conferma } from './finestre.js';
import { deleteBooking } from './api.js';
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

// La può cancellare chiunque giochi, o l'admin: chi lo fa deve sapere che vale per tutti,
// e che gli altri lo leggono solo quando aprono l'app (cancellate.js)
export async function cancella(p, daAdmin) {
  const effetto = daAdmin ? 'Prenotata da ' + p.prenotato_da + '. Chi gioca lo legge quando apre l\'app.'
    : p.names.length > 1 ? 'Salta per tutti i giocatori, non solo per te. ' + (p.names.slice(1).every(n => /^ospite$|\(ospite\)$/i.test(n))
      ? 'Gli ospiti non hanno l\'app: avvisali tu.' : 'Gli altri lo leggono quando aprono l\'app: se manca poco, avvisali anche tu.')
    : 'L\'orario torna libero per gli altri.';
  if (!await conferma({ titolo: 'Cancellare la prenotazione?', testo: quando(p) + '. ' + effetto, si: 'Cancella', no: 'Tienila', pericolo: true })) return;
  try {
    const fatto = await deleteBooking(p.id, state.loggedUser.accessToken);
    if (fatto === undefined) return;
    cancellata(!fatto ? 'Questa prenotazione non c\'è più: era già stata cancellata.'
      : fatto.avvisati ? 'Prenotazione cancellata' : 'Cancellata, ma l\'avviso non è partito: dillo tu agli altri giocatori.');
  } catch (e) {
    showToast(e instanceof TypeError ? 'Connessione assente: la prenotazione c\'è ancora. Riprova.' : e.message);
  }
}
