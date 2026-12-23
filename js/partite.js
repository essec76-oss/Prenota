// ============================================================
// partite.js — Le mie partite e il dettaglio di una prenotazione
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { escapeHtml, giornoVicino, ico, iniziali, showToast } from './utils.js';
import { apriFinestra } from './finestre.js';
import { loadPrenotazioniFuture, loadKeyboxForBooking, fetchOwnCode } from './api.js';
import { isOwnBooking, latiPartita, tipoPartita, htmlLati, htmlTipo } from './ui.js';
import { fineOrario, isSlotPassed } from './slots.js';
import { cancellaMia, cancellaDaAdmin, openCancelModal } from './cancel.js';
import { vaiA } from './viste.js';

const ore = t => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60;
const mioNome = () => (state.loggedUser.nome + ' ' + state.loggedUser.cognome).trim().toLowerCase();

function vuoto(icona, titolo, testo, pulsante, alTocco) {
  const el = document.getElementById('partite-elenco');
  el.innerHTML = '<div class="gruppo empty-msg">' + ico(icona) + '<b>' + titolo + '</b>' + testo + '<br><button class="btn-confirm">' + pulsante + '</button></div>';
  el.querySelector('button').addEventListener('click', alTocco);
}

export async function renderPartite() {
  const el = document.getElementById('partite-elenco');
  if (!state.loggedUser) {
    vuoto('partite', 'Le tue partite, tutte qui', 'Entra per vedere quando giochi, con chi, e il codice Key Box.', 'Entra',
      () => import('./auth.js').then(m => m.apriAccesso(renderPartite)));
    return;
  }
  if (!el.querySelector('.biglietto')) el.innerHTML = '<div class="gruppo">' + '<div class="attesa"></div>'.repeat(3) + '</div>';

  const utente = state.loggedUser;
  const tutte = await loadPrenotazioniFuture();
  if (tutte === undefined || utente !== state.loggedUser) return;
  if (!tutte) {
    vuoto('scollegato', 'Non riesco a caricare le partite', 'Controlla la connessione e riprova.', 'Riprova', renderPartite);
    return;
  }
  // Mie quelle che ho prenotato io e quelle in cui qualcuno mi ha messo tra i giocatori
  const mie = tutte.filter(p => (isOwnBooking(p) || p.names.some(n => n.toLowerCase() === mioNome()))
    && !isSlotPassed(p.date, ore(fineOrario(p.field, p.time)), 0));
  if (!mie.length) {
    vuoto('partite', 'Nessuna partita in programma', 'Scegli un giorno e prenota il campo.', 'Prenota un campo', () => vaiA('prenota'));
    return;
  }

  el.innerHTML = '';
  mie.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'biglietto del-' + p.field + (i ? ' piccolo' : '');
    b.innerHTML = '<svg class="linee" aria-hidden="true" viewBox="0 0 390 262" preserveAspectRatio="xMaxYMid slice"><g transform="translate(118 -120) rotate(24) scale(26)"><use href="#campo-' + p.field + '"/></g></svg>'
      + '<div class="quando">' + giornoVicino(p.date) + ', ' + FIELDS[p.field].label.toLowerCase() + '</div>'
      + '<div class="ora">' + escapeHtml(p.time) + ' <small>fino alle ' + fineOrario(p.field, p.time) + '</small></div>'
      + '<div class="fondo">' + htmlLati(p.names) + htmlTipo(p.names, p.field, p.modalita) + '</div>';
    b.addEventListener('click', () => apriPartita(p));
    el.appendChild(b);
    // Il codice serve per la prossima partita; per le altre è nel dettaglio
    if (i || !isOwnBooking(p)) return;
    b.insertAdjacentHTML('beforeend', rigaChiave('····'));
    loadKeyboxForBooking(p.id, utente.accessToken).then(c => {
      const riga = b.querySelector('.key-box');
      if (c) riga.querySelector('.numero').textContent = c; else riga.remove();
    });
  });
}

const rigaChiave = codice => '<div class="codice-riga key-box"><span><b>Key Box</b><small>Il codice da usare al campo</small></span><span class="numero">' + codice + '</span></div>';

// ---------- DETTAGLIO: dagli orari o da «Le mie partite» ----------
export function apriPartita(p) {
  const mia = isOwnBooking(p);
  const admin = !!(state.adminMode && state.loggedUser && state.loggedUser.is_admin);
  const iniziata = isSlotPassed(p.date, ore(p.time));
  const tipo = tipoPartita(p.names, p.field, p.modalita);
  const persona = n => '<div class="giocatore"><span class="faccia">' + escapeHtml(iniziali(n)) + '</span><span>' + escapeHtml(n) + '</span></div>';

  const azioni = iniziata || !state.loggedUser ? '' : [
    mia && '<button class="btn-cancel btn-pericolo" id="partita-cancella">Cancella prenotazione</button>',
    !mia && admin && '<button class="btn-cancel btn-pericolo" id="partita-admin">Cancella come amministratore</button>',
    !mia && !admin && '<button class="btn-cancel" id="partita-codice">Cancella con il codice</button>'
  ].filter(Boolean).join('');

  const foglio = apriFinestra(`
    <h2>${giornoVicino(p.date)}, ${escapeHtml(p.time)}</h2>
    <p class="meta">${FIELDS[p.field].label}${tipo ? ', ' + tipo.toLowerCase() : ''}, fino alle ${fineOrario(p.field, p.time)}.${mia ? '' : ' Prenotata da ' + escapeHtml(p.prenotato_da) + '.'}</p>
    <div class="squadre">${latiPartita(p.names).map(l => l.map(persona).join('')).join('<div class="contro">contro</div>')}</div>
    ${mia || admin ? rigaChiave('····') : ''}
    ${mia && !iniziata ? '<div class="codice-riga"><span><b>Codice di cancellazione</b><small>Dallo a chi deve cancellarla al posto tuo</small></span><button class="pillola" id="partita-mostra">Mostra</button></div>' : ''}
    ${azioni ? '<div class="modal-actions">' + azioni + '</div>' : ''}
  `, { classe: 'del-' + p.field });

  const chiave = foglio.querySelector('.key-box');
  if (chiave) loadKeyboxForBooking(p.id, state.loggedUser.accessToken).then(c => {
    if (c) chiave.querySelector('.numero').textContent = c; else chiave.remove();
  });
  const al = (id, fn) => { const b = foglio.querySelector('#' + id); if (b) b.addEventListener('click', () => fn(b)); };
  al('partita-cancella', () => cancellaMia(p));
  al('partita-admin', () => cancellaDaAdmin(p));
  al('partita-codice', () => openCancelModal(p));
  al('partita-mostra', async b => {
    b.disabled = true;
    try {
      const { ok, data } = await fetchOwnCode(p.id, state.loggedUser.codice, state.loggedUser.accessToken);
      if (!ok || !data.success) throw new Error(data.error || 'Non riesco a leggere il codice');
      b.outerHTML = '<span class="numero booking-code">' + escapeHtml(data.code) + '</span>';
    } catch (e) {
      b.disabled = false;
      showToast(e instanceof TypeError ? 'Connessione assente. Riprova.' : e.message);
    }
  });
}
