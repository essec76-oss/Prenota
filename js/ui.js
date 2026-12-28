// ============================================================
// ui.js — Funzioni di rendering dell'interfaccia utente
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { escapeHtml, iniziali } from './utils.js';

// ---------- COLLEGATO / NON COLLEGATO ----------
export function showAuthUI() {
  document.getElementById('auth-section').style.display = 'block';
  document.getElementById('logged-in-extras').style.display = 'none';
  renderAvatar();
}

export function showLoggedInUI() {
  document.getElementById('auth-section').style.display = 'none';
  document.getElementById('logged-in-extras').style.display = 'block';
}

// In alto, in ogni schermata: il nome di chi è entrato e a destra le sue iniziali, oppure «Accedi»
export function renderAvatar() {
  const el = document.getElementById('avatar'), chi = document.getElementById('chi-sei');
  const u = state.loggedUser;
  const nome = u ? u.nome + ' ' + u.cognome : '';
  chi.hidden = !u;
  chi.textContent = nome;
  // Quello che si legge solo da dentro o solo da fuori (index.html)
  document.querySelectorAll('[data-chi]').forEach(e => { e.hidden = (e.dataset.chi === 'dentro') !== !!u; });
  el.classList.toggle('iniziali', !!u);
  el.textContent = u ? iniziali(nome) : 'Accedi';
  if (u) el.setAttribute('aria-label', 'Profilo di ' + nome); else el.removeAttribute('aria-label');
}

// ---------- COLORE DEL CAMPO ----------
// Lo stesso colore va alla barra di stato del telefono: la testata arriva fino al bordo dello schermo
export function setAccent(field) {
  document.body.dataset.campo = field;
  document.getElementById('colore-barra').content =
    getComputedStyle(document.documentElement).getPropertyValue(field === 'padel' ? '--blu' : '--terra').trim();
}

// ---------- TESSERA ----------
const inProva = () => state.loggedUser.livello === 'Prova'; // al posto del livello lo dice il server

export function renderUserBadge() {
  const u = state.loggedUser;
  if (!u) return;
  document.getElementById('user-name-display').textContent = u.nome + ' ' + u.cognome;
  document.getElementById('user-badge').textContent = u.livello || '';
  document.getElementById('user-sport').textContent = [u.is_tennis_member && 'Tennis', u.is_padel_member && 'Padel'].filter(Boolean).join(' e ');
  renderAvatar();
}

// Negli ultimi 30 giorni l'avviso sta in Prenota, la prima schermata, e nel Profilo sotto la tessera
export function renderTesseratoExpiry() {
  const el = document.getElementById('tesserato-expiry');
  const avvisi = document.querySelectorAll('.tessera-avviso');
  const u = state.loggedUser;
  el.textContent = '';
  avvisi.forEach(a => { a.hidden = true; });
  if (!u || !u.scadenza) return;
  const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  const scad = new Date(u.scadenza + 'T00:00:00');
  const giorni = Math.round((scad - oggi) / (1000 * 60 * 60 * 24));
  el.textContent = 'Valida fino al ' + scad.toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric', year: 'numeric' });
  if (giorni > 30) return;
  const testo = (inProva() ? 'La tua prova finisce ' : 'La tua tessera scade ') + (giorni <= 0 ? 'oggi' : 'tra ' + giorni + (giorni === 1 ? ' giorno' : ' giorni')) + '. '
    + (inProva() ? 'Per continuare a giocare scrivi al direttivo dalla schermata Circolo.' : u.is_admin || u.is_direttivo ? 'Puoi rinnovarla da Gestione, in Tesserati.' : 'Per rinnovarla scrivi al direttivo dalla schermata Circolo.');
  avvisi.forEach(a => { a.textContent = testo; a.hidden = false; });
}

// ---------- CHI PUÒ PRENOTARE ----------
export function canBookField(field) {
  const loggedUser = state.loggedUser;
  if (!loggedUser) return false;
  if (field === 'tennis') return !!loggedUser.is_tennis_member;
  if (field === 'padel') return !!loggedUser.is_padel_member;
  return false;
}

// La tessera deve valere anche il giorno in cui si gioca, non solo oggi (date scritte AAAA-MM-GG)
export const tesseraVale = giorno => !state.loggedUser.scadenza || giorno <= state.loggedUser.scadenza;

export function isOwnBooking(booking) {
  const loggedUser = state.loggedUser;
  if (!loggedUser) return false;
  if (loggedUser.tipo === 'tesserato') return booking.tesserato_id === loggedUser.id;
  if (loggedUser.tipo === 'ospite') return booking.ospite_id === loggedUser.id;
  return false;
}

// Mie quelle che ho prenotato io e quelle in cui qualcuno mi ha messo tra i giocatori
export function giocoIo(booking) {
  const u = state.loggedUser;
  if (!u) return false;
  const mioNome = (u.nome + ' ' + u.cognome).trim().toLowerCase();
  return isOwnBooking(booking) || booking.names.some(n => n.toLowerCase() === mioNome);
}

// Perché non si può prenotare il campo o il giorno che si sta guardando
export function renderFieldNote() {
  const noteEl = document.getElementById('field-note');
  const u = state.loggedUser;
  noteEl.textContent = !u ? ''
    : !canBookField(state.currentField) ? 'La tua tessera non comprende il ' + FIELDS[state.currentField].label.toLowerCase() + ': puoi vedere gli orari ma non prenotare questo campo.'
    : !tesseraVale(state.selectedDate) ? 'La tua ' + (inProva() ? 'prova finisce' : 'tessera scade') + ' il ' + new Date(u.scadenza + 'T00:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })
      + ': per prenotare questo giorno ' + (inProva() ? 'ti serve la tessera.' : 'devi prima rinnovarla.')
    : '';
  noteEl.hidden = !noteEl.textContent;
}

// ---------- NOMI DI UNA PARTITA ----------
// Un lato per riga, come sul tabellone: in doppio i primi due nomi giocano insieme
export function latiPartita(names) {
  if (names.length === 4) return [[names[0], names[1]], [names[2], names[3]]];
  if (names.length === 2) return [[names[0]], [names[1]]];
  return [names];
}

export function tipoPartita(names, field, modalita) {
  if (modalita === 'torneo') return 'Torneo';
  if (modalita === 'allenamento' || names.length === 1) return 'Allenamento';
  if (field === 'tennis' && names.length === 2) return 'Singolo';
  if (field === 'tennis' && names.length === 4) return 'Doppio';
  return '';
}

// In più di due i cognomi si accorciano («Lisa C.», «Luca R. (ospite)»): quelli interi sono nel dettaglio.
// Lo spazio è di quelli che non vanno a capo: l'iniziale resta accanto al nome anche sui telefoni stretti
const nomeCorto = n => n.replace(/^(\S+)\s+([^\s(])\S*.*?( \(ospite\))?$/, '$1\u00A0$2.$3');

export function htmlLati(names, interi) {
  const mostra = n => escapeHtml(names.length > 2 && !interi ? nomeCorto(n) : n);
  return '<span class="lati">' + latiPartita(names).map(l => '<span class="lato">' + l.map(mostra).join(', ') + '</span>').join('') + '</span>';
}

// Quattro nomi dicono già «doppio»: lo spazio serve a loro
export function htmlTipo(names, field, modalita) {
  const t = names.length === 4 && !modalita ? '' : tipoPartita(names, field, modalita);
  return t ? '<span class="tipo' + (modalita === 'torneo' ? ' torneo' : '') + '">' + t + '</span>' : '';
}

// Le righe del campo dietro a un biglietto
export const lineeBiglietto = field => '<svg class="linee" aria-hidden="true" viewBox="0 0 390 262" preserveAspectRatio="xMaxYMid slice"><g transform="translate(118 -120) rotate(24) scale(26)"><use href="#campo-' + field + '"/></g></svg>';

// ---------- CAMBIO CAMPO ----------
export async function switchField(field) {
  if (field === state.currentField) return;
  state.currentField = field;
  ['tennis', 'padel'].forEach(f => {
    const tab = document.getElementById('tab-' + f);
    tab.classList.toggle('active', f === field);
    tab.setAttribute('aria-selected', f === field);
  });
  setAccent(field);
  state.bookingsCache = {};

  // Import dinamici per evitare dipendenze circolari
  const { updateBookingDots } = await import('./calendar.js');
  const { renderSlots } = await import('./slots.js');
  renderSlots(field === 'padel' ? 'da-destra' : 'da-sinistra');
  updateBookingDots();
}
