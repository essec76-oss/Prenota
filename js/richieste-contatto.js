// ============================================================
// richieste-contatto.js — Modulo "Richiedi contatto" (pubblico)
// ============================================================

import { escapeHtml, ico } from './utils.js';
import { apriFinestra, closeModal } from './finestre.js';
import { inviaRichiesta } from './api.js';

// utente: chi ha la tessera scaduta o disattivata (dati già compilati), oppure null per chiunque altro
export function mostraFormRichiestaContatto(utente) {
  const nome = utente ? escapeHtml(utente.nome) : '';
  const cognome = utente ? escapeHtml(utente.cognome) : '';
  const sport = utente ? utente.sport : 'both';
  const fisso = utente ? 'readonly' : '';
  const scaduta = utente && utente.scadenza ? ' il ' + escapeHtml(utente.scadenza.split('-').reverse().join('/')) : '';
  const titolo = !utente ? 'Contatta il direttivo' : utente.inattivo ? 'Il tuo account non è attivo' : 'La tua tessera è scaduta' + scaduta;
  const testo = !utente ? 'Lascia i tuoi dati: ti ricontatta una persona del direttivo.'
    : 'Per tornare a prenotare va rinnovata. Lascia il telefono e una persona del direttivo ti ricontatta.';

  apriFinestra(`
    <h2>${titolo}</h2>
    <p class="meta">${testo}</p>
    <div class="name-field"><label for="rich-nome">Nome</label>
      <input id="rich-nome" type="text" autocomplete="given-name" value="${nome}" ${fisso}></div>
    <div class="name-field"><label for="rich-cognome">Cognome</label>
      <input id="rich-cognome" type="text" autocomplete="family-name" value="${cognome}" ${fisso}></div>
    <div class="name-field"><label for="rich-telefono">Telefono</label>
      <input id="rich-telefono" type="tel" autocomplete="tel"></div>
    <div class="name-field"><label for="rich-sport">Cosa ti interessa</label>
      <select id="rich-sport">
        <option value="both" ${sport === 'both' ? 'selected' : ''}>Tennis e padel</option>
        <option value="tennis" ${sport === 'tennis' ? 'selected' : ''}>Solo tennis</option>
        <option value="padel" ${sport === 'padel' ? 'selected' : ''}>Solo padel</option>
      </select></div>
    <div class="name-field"><label for="rich-messaggio">Messaggio (facoltativo)</label>
      <textarea id="rich-messaggio" placeholder="Per esempio: vorrei provare, che orari ci sono?"></textarea></div>
    <label class="privacy-row">
      <input type="checkbox" id="rich-privacy">
      <span>Acconsento al trattamento dei miei dati personali (nome, cognome, telefono, sport, messaggio) da parte del Tennis Club Nulvi, esclusivamente per essere contattato in merito a questa richiesta. I dati non saranno ceduti a terzi. Per esercitare i tuoi diritti puoi rivolgerti direttamente al circolo.</span>
    </label>
    <div class="form-error" id="rich-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm" id="rich-invia">Invia la richiesta</button></div>
  `);
  document.getElementById('rich-invia').addEventListener('click', () => inviaRichiestaContatto(utente ? utente.codice : ''));
}

async function inviaRichiestaContatto(codiceOspite) {
  const errorEl = document.getElementById('rich-error');
  const btn = document.getElementById('rich-invia');
  const nome = (document.getElementById('rich-nome').value || '').trim();
  const cognome = (document.getElementById('rich-cognome').value || '').trim();
  const telefono = (document.getElementById('rich-telefono').value || '').trim();
  const sport = document.getElementById('rich-sport').value;
  const messaggio = (document.getElementById('rich-messaggio').value || '').trim();
  const privacy = document.getElementById('rich-privacy').checked;

  if (!nome || !cognome || !telefono) {
    errorEl.textContent = 'Nome, cognome e telefono sono obbligatori.';
    return;
  }
  if (!privacy) {
    errorEl.textContent = 'Per inviare la richiesta serve il consenso qui sopra.';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Invio…';
  errorEl.textContent = '';

  try {
    const { ok, data } = await inviaRichiesta({
      azione: 'crea',
      nome, cognome, telefono, sport, messaggio,
      privacy_ok: privacy,
      codice_ospite_originale: codiceOspite || null
    });
    if (!ok || !data.success) throw new Error(data.error || 'Invio non riuscito.');

    apriFinestra(`
      <div class="empty-msg">${ico('ok')}<b>Richiesta inviata</b>Una persona del direttivo ti ricontatta al numero che hai lasciato.</div>
      <div class="modal-actions"><button class="btn-confirm" id="rich-ok">Fatto</button></div>`);
    document.getElementById('rich-ok').addEventListener('click', closeModal);
  } catch (e) {
    errorEl.textContent = e instanceof TypeError ? 'Connessione assente: la richiesta non è partita. Riprova.' : e.message;
    btn.disabled = false;
    btn.textContent = 'Invia la richiesta';
  }
}
