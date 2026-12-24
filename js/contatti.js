// ============================================================
// contatti.js — Chiama, WhatsApp e Copia, per richieste e tesserati
// ============================================================

import { state } from './state.js';
import { escapeHtml, ico, copiaTesto, numeroWhatsApp, showToast } from './utils.js';

// Un nome scritto tutto maiuscolo o tutto minuscolo torna con la sola iniziale grande
const nomePulito = n => n === n.toUpperCase() || n === n.toLowerCase() ? n.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, c => c.toUpperCase()) : n;

// Come comincia ogni messaggio già scritto per WhatsApp: si può cambiare prima di inviarlo
export const saluto = nome => 'Ciao ' + nomePulito(nome.trim()) + ', sono ' + nomePulito(state.loggedUser.nome.trim()) + ' del Tennis Club Nulvi.';

// Dove porta un numero: alla chat di WhatsApp, vuoto per i fissi italiani
export function chatWhatsApp(telefono, messaggio) {
  const wa = numeroWhatsApp(telefono);
  return wa && 'https://wa.me/' + wa + '?text=' + encodeURIComponent(messaggio);
}

// I tre tasti su una riga; senza numero non c'è niente
export function tastiContatto(telefono, messaggio) {
  const cifre = String(telefono || '').replace(/[^\d+]/g, '');
  const chat = chatWhatsApp(telefono, messaggio);
  return cifre && `<div class="gruppo contatti">
        <a class="riga" id="ct-chiama" href="tel:${escapeHtml(cifre)}" style="color:inherit;text-decoration:none;">${ico('telefono')}<b>Chiama</b></a>
        ${chat ? `<a class="riga" id="ct-whatsapp" href="${chat}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none;">${ico('scrivi')}<b>WhatsApp</b></a>` : ''}
        <button class="riga" id="ct-copia" data-numero="${escapeHtml(cifre)}" aria-label="Copia il numero">${ico('copia')}<b>Copia</b></button>
      </div>`;
}

export function collegaCopia(dove) {
  const b = dove.querySelector('#ct-copia');
  if (b) b.addEventListener('click', async () => showToast(await copiaTesto(b.dataset.numero) ? 'Numero copiato' : 'Copia non riuscita'));
}
