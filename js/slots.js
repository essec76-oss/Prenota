// ============================================================
// slots.js — Orari del giorno: liberi, prenotati, propri
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { dateKey, fmtTime, giornoEsteso, ico } from './utils.js';
import { loadBookings, loadKeyboxForBooking } from './api.js';
import { canBookField, tesseraVale, isOwnBooking, giocoIo, renderFieldNote, htmlLati, htmlTipo } from './ui.js';
import { renderDayNav } from './calendar.js';

export function buildSlots(field) {
  const f = FIELDS[field];
  const slots = [];
  const stepHours = f.slotMinutes / 60;
  for (let h = f.start; h + stepHours <= f.end + 0.001; h += stepHours) {
    slots.push({ start: h, end: h + stepHours });
  }
  return slots;
}

// Prenotazioni fatte quando il tennis era a slot di 1 ora (es. 15:00): restano al loro posto
// e tolgono dall'elenco gli orari nuovi, ancora liberi, che ci si sovrappongono
function conOrariVecchi(slots, bookings) {
  const vecchi = Object.keys(bookings)
    .filter(t => !slots.some(s => fmtTime(s.start) === t))
    .map(t => {
      const [h, m] = t.split(':').map(Number);
      const start = h + m / 60;
      return { start, end: start + 1 };
    });
  return slots
    .filter(s => bookings[fmtTime(s.start)] || !vecchi.some(v => s.start < v.end && v.start < s.end))
    .concat(vecchi)
    .sort((a, b) => a.start - b.start);
}

// Fine di una prenotazione già salvata, comprese quelle da 1 ora
export function fineOrario(field, time) {
  const s = conOrariVecchi(buildSlots(field), { [time]: true }).find(x => fmtTime(x.start) === time);
  return fmtTime(s.end);
}

export function isSlotPassed(dateStr, ora, anticipo = 10) {
  const now = new Date();
  const todayStr = dateKey(now);
  if (dateStr !== todayStr) return false;
  const slotMinutes = Math.floor(ora * 60);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return slotMinutes <= nowMinutes + anticipo;
}

// Dopo l'ultimo orario prenotabile di oggi si parte da domani
export function primoGiornoUtile() {
  const oggi = dateKey(state.today);
  const ultimi = Object.keys(FIELDS).map(f => buildSlots(f).pop().start);
  if (!isSlotPassed(oggi, Math.max(...ultimi))) return oggi;
  const domani = new Date(state.today);
  domani.setDate(domani.getDate() + 1);
  return dateKey(domani);
}

// Codice Key Box: il server lo dà solo ai tesserati in campo (o all'admin). Arriva dopo, nel posto già pronto.
// Si vede da un'ora prima dell'inizio a mezz'ora dopo. Prima c'è scritto da che ora; se la pagina resta aperta
// compare e sparisce da solo
export async function riempiChiave(riga, bookingId) {
  const utente = state.loggedUser;
  const chiave = await loadKeyboxForBooking(bookingId, utente.accessToken);
  if (!riga.isConnected) return;
  if (!chiave) { riga.remove(); return; }
  riga.classList.toggle('presto', !chiave.codice);
  const alle = ora => new Date(ora).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
  riga.querySelector('.numero').textContent = chiave.codice || 'dalle ' + alle(chiave.visibile_dal);
  const nota = riga.querySelector('small');
  if (nota) nota.textContent = !chiave.codice ? 'Si vede un\'ora prima' : chiave.visibile_fino ? (chiave.cambiato ? 'Cambiato,' : 'Visibile') + ' fino alle ' + alle(chiave.visibile_fino) : 'Il codice da usare al campo';
  // L'admin lo vede sempre: per lui non c'è un'ora in cui sparisce
  const cambia = chiave.codice ? chiave.visibile_fino && new Date(chiave.visibile_fino) : new Date(chiave.visibile_dal);
  if (cambia && cambia < utente.sessioneFino) {
    setTimeout(() => { if (riga.isConnected && state.loggedUser === utente) riempiChiave(riga, bookingId); }, Math.max(cambia - Date.now() + 3000, 30000));
  }
}

function mettiChiave(dove, bookingId) {
  dove.insertAdjacentHTML('beforeend', '<span class="chiave-piccola">Key Box <b class="numero">····</b></span>');
  riempiChiave(dove.lastElementChild, bookingId);
}

const orario = s => '<span class="time">' + fmtTime(s.start) + '<small>' + fmtTime(s.end) + '</small></span>';

// verso: da che lato entrano gli orari quando si cambia giorno o campo
export async function renderSlots(verso = '') {
  const title = document.getElementById('slots-title');
  const liberiEl = document.getElementById('slots-liberi');
  const list = document.getElementById('slot-list');
  if (!state.selectedDate) return;
  const giorno = state.selectedDate;
  const campo = state.currentField;

  renderDayNav();
  renderFieldNote();
  title.textContent = giornoEsteso(giorno);
  // Mentre carica lascia l'elenco precedente, sbiadito e non toccabile: la pagina non salta
  if (list.children.length) list.classList.add('carica');
  else list.innerHTML = '<div class="attesa"></div>'.repeat(8);

  const bookings = await loadBookings(giorno, campo);
  if (bookings === undefined || giorno !== state.selectedDate || campo !== state.currentField) return;
  if (!bookings) {
    list.classList.remove('carica');
    liberiEl.textContent = '';
    list.innerHTML = '<div class="empty-msg">' + ico('scollegato') + '<b>Non riesco a caricare gli orari</b>Controlla la connessione e riprova.<br><button class="clean-btn" id="riprova-orari">Riprova</button></div>';
    document.getElementById('riprova-orari').addEventListener('click', () => renderSlots());
    return;
  }

  const slots = conOrariVecchi(buildSlots(campo), bookings);
  const puoPrenotare = !state.loggedUser || (canBookField(campo) && tesseraVale(giorno));
  list.innerHTML = '';
  list.classList.remove('carica', 'da-destra', 'da-sinistra');
  if (verso) { list.getBoundingClientRect(); list.classList.add(verso); }
  let passati = 0, liberi = 0;

  slots.forEach(s => {
    const timeId = fmtTime(s.start);
    const booking = bookings[timeId];

    // Un orario libero sparisce 10 minuti prima dell'inizio; uno prenotato resta fino alla fine
    if (booking ? isSlotPassed(giorno, s.end, 0) : isSlotPassed(giorno, s.start)) { passati++; return; }

    const row = document.createElement(booking || puoPrenotare ? 'button' : 'div');
    if (booking && !state.loggedUser) {
      row.className = 'slot booked riservata';
      row.innerHTML = orario(s) + '<span class="partita"><span class="lati"><span class="lato">Occupato</span></span>' + (booking.modalita === 'torneo' ? '<span class="tipo torneo">Torneo</span>' : '') + '</span>';
      row.setAttribute('aria-label', 'Occupato dalle ' + timeId + ' alle ' + fmtTime(s.end) + '. Entra per vedere chi gioca');
      row.addEventListener('click', () => import('./auth.js').then(m => m.apriAccesso(null, 'Nomi dei giocatori visibili solo ai tesserati.')));
    } else if (booking) {
      const mia = isOwnBooking(booking);
      row.className = 'slot booked' + (mia ? ' mia' : '');
      row.innerHTML = orario(s) + '<span class="partita">' + htmlLati(booking.names) + htmlTipo(booking.names, campo, booking.modalita) + '</span>';
      row.addEventListener('click', () => import('./partite.js').then(m => m.apriPartita({ ...booking, field: campo, date: giorno, time: timeId })));
      if (giocoIo(booking) || state.adminMode) mettiChiave(row.querySelector('.lati'), booking.id);
    } else {
      liberi++;
      row.className = 'slot available';
      row.innerHTML = orario(s) + '<span class="status">Libero</span>' + (puoPrenotare ? '<span class="book-btn">Prenota</span>' : '');
      if (puoPrenotare) {
        row.setAttribute('aria-label', 'Prenota dalle ' + timeId + ' alle ' + fmtTime(s.end));
        row.addEventListener('click', () => import('./foglio-prenota.js').then(m => m.prenota(s, timeId)));
      }
    }
    list.appendChild(row);
  });

  liberiEl.textContent = liberi === 0 ? '' : liberi + (liberi === 1 ? ' orario libero' : ' orari liberi');
  if (passati === slots.length) {
    list.innerHTML = '<div class="empty-msg">' + ico('orologio') + '<b>Per oggi è finita</b>Non ci sono più orari disponibili: scegli un altro giorno.</div>';
  } else if (passati) {
    list.insertAdjacentHTML('beforeend', '<div class="slot-nota">Gli orari già passati di oggi non sono mostrati.</div>');
  }
}
