// ============================================================
// cancellate.js — Avviso a tutta pagina: prenotazioni cancellate da un altro giocatore o dall'admin
// ============================================================
// Lo trova chi giocava, appena entra nell'app. Sparisce per sempre con «Ho capito»:
// chi lo chiude in un altro modo lo ritrova al prossimo accesso.
// ============================================================

import { FIELDS } from './config.js';
import { state } from './state.js';
import { dateKey, escapeHtml, fmtTime, giornoEsteso, giornoVicino, ico } from './utils.js';
import { loadCancellate, segnaCancellateLette } from './api.js';
import { htmlLati, htmlTipo, lineeBiglietto } from './ui.js';
import { fineOrario } from './slots.js';

function quando(momento) {
  const d = new Date(momento);
  return giornoVicino(dateKey(d)).toLowerCase() + ' alle ' + fmtTime(d.getHours() + d.getMinutes() / 60);
}

function biglietto(p) {
  const nomi = p.names.split(',').map(s => s.trim()).filter(Boolean);
  return `
    <div class="biglietto del-${p.field}">${lineeBiglietto(p.field)}
      <div class="quando">${giornoEsteso(p.date)}, ${FIELDS[p.field].label.toLowerCase()}</div>
      <div class="ora"><s>${escapeHtml(p.time)}</s> <small>fino alle ${fineOrario(p.field, p.time)}</small></div>
      <div class="fondo">${htmlLati(nomi, true)}${htmlTipo(nomi, p.field, p.modalita)}</div>
    </div>
    <dl class="gruppo">
      <div><dt>Cancellata ${quando(p.creato_il)} da</dt><dd>${escapeHtml(p.cancellata_da)}</dd></div>
      <div><dt>Prenotata da</dt><dd>${escapeHtml(p.prenotato_da)}</dd></div>
    </dl>`;
}

// Già lette in questa visita: tornando subito sull'app il server potrebbe non averle ancora tolte
const lette = new Set();

export async function mostraCancellate() {
  const utente = state.loggedUser;
  if (!utente) return;
  const lista = (await loadCancellate(utente.accessToken)).filter(p => !lette.has(p.id));
  if (!lista.length || utente !== state.loggedUser || document.querySelector('.cancellate')) return;

  // Un <dialog> sta sopra a tutto: una prenotazione lasciata a metà resta aperta lì sotto
  const d = document.createElement('dialog');
  d.className = 'cancellate';
  d.setAttribute('aria-labelledby', 'cancellate-titolo');
  d.innerHTML = `
    <div class="cancellate-testa">${ico('x')}<h2 id="cancellate-titolo">${lista.length > 1 ? lista.length + ' prenotazioni cancellate' : 'Prenotazione cancellata'}</h2></div>
    <div class="cancellate-corpo">${lista.map(biglietto).join('')}
      <div class="modal-actions"><button class="btn-confirm">Ho capito</button></div>
    </div>`;
  d.querySelector('button').addEventListener('click', () => {
    lista.forEach(p => lette.add(p.id));
    segnaCancellateLette(lista.map(p => p.id), utente.accessToken);
    d.remove();
  });
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  if (d.showModal) d.showModal();
}
