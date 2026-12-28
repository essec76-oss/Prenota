// ============================================================
// richieste-contatto.js — Modulo "Richiedi contatto" (pubblico)
// ============================================================

import { escapeHtml, ico } from './utils.js';
import { apriFinestra, closeModal } from './finestre.js';
import { inviaRichiesta } from './api.js';

// Controlla quante cifre ha il telefono e lo mette in un formato unico: «+39 333 1234567».
// Italia: cellulare 10 cifre, fisso da 9 a 11. Estero: con + o 00 davanti.
// Le stesse regole sono in lib/telefono.js, che ha l'ultima parola.
export function leggiTelefono(testo) {
  const n = String(testo || '').replace(/[^\d+]/g, '').replace(/^00/, '+');
  if (/^\+(?!39)/.test(n)) {
    return /^\+[1-9]\d{7,14}$/.test(n) ? { numero: n } : { errore: 'Numero estero non valido: controlla le cifre dopo il +.' };
  }
  const valido = c => /^(3\d{9}|0\d{8,10})$/.test(c);
  let cifre = n.replace(/^\+39/, '').replace(/\D/g, '');
  if (!valido(cifre) && cifre.startsWith('39') && valido(cifre.slice(2))) cifre = cifre.slice(2); // 39 scritto senza il +
  const cellulare = cifre[0] === '3';
  if (valido(cifre)) return { numero: '+39 ' + (cellulare ? cifre.slice(0, 3) + ' ' + cifre.slice(3) : cifre) };
  if (cellulare) return { errore: 'Numero troppo ' + (cifre.length < 10 ? 'corto' : 'lungo') + ': un cellulare ha 10 cifre.' };
  if (cifre[0] === '0') return { errore: cifre.length < 9 ? 'Numero troppo corto: un fisso ha almeno 9 cifre, per esempio 079 123456.' : 'Numero troppo lungo: un fisso ha al massimo 11 cifre.' };
  return { errore: 'Controlla il numero: un cellulare inizia per 3, un fisso per 0.' };
}

// Lunghezza massima dei testi: le stesse misure sono in api/richieste.js, che ha l'ultima parola
const MAX_NOME = 60, MAX_MESSAGGIO = 1000;

// utente: chi ha la tessera scaduta, disattivata o da pagare, o la prova finita (dati già compilati), oppure null per chiunque altro
export function mostraFormRichiestaContatto(utente) {
  const nome = utente ? escapeHtml(utente.nome) : '';
  const cognome = utente ? escapeHtml(utente.cognome) : '';
  const sport = utente ? utente.sport : 'both';
  const fisso = utente ? 'readonly' : '';
  const scaduta = utente && utente.scadenza ? ' il ' + escapeHtml(utente.scadenza.split('-').reverse().join('/')) : '';
  const titolo = !utente ? 'Contatta il direttivo'
    : utente.da_pagare ? 'Manca il pagamento ' + (utente.inattivo || utente.prova ? 'della tessera' : 'del rinnovo') : utente.inattivo ? 'Il tuo account non è attivo'
    : (utente.prova ? 'La tua prova è finita' : 'La tua tessera è scaduta') + scaduta;
  const testo = !utente ? 'Lascia i tuoi dati: ti ricontatta una persona del direttivo.'
    : utente.da_pagare ? 'Puoi entrare appena il direttivo lo segna. Se hai già pagato, o vuoi sapere come fare, lascia il telefono: ti ricontatta una persona del direttivo.'
    : (utente.prova && !utente.inattivo ? 'Per continuare a giocare serve la tessera.' : 'Per tornare a prenotare va rinnovata.') + ' Lascia il telefono e una persona del direttivo ti ricontatta.';

  apriFinestra(`
    <h2>${titolo}</h2>
    <p class="meta">${testo}</p>
    <div class="name-field"><label for="rich-nome">Nome</label>
      <input id="rich-nome" type="text" maxlength="${MAX_NOME}" autocomplete="given-name" value="${nome}" ${fisso}></div>
    <div class="name-field"><label for="rich-cognome">Cognome</label>
      <input id="rich-cognome" type="text" maxlength="${MAX_NOME}" autocomplete="family-name" value="${cognome}" ${fisso}></div>
    <div class="name-field"><label for="rich-telefono">Telefono</label>
      <div class="prefisso"><span aria-hidden="true">+39</span><input id="rich-telefono" type="tel" autocomplete="tel" aria-describedby="rich-telefono-errore"></div>
      <div class="form-error" id="rich-telefono-errore" role="alert"></div></div>
    <div class="name-field"><label for="rich-sport">Cosa ti interessa</label>
      <select id="rich-sport">
        <option value="both" ${sport === 'both' ? 'selected' : ''}>Tennis e padel</option>
        <option value="tennis" ${sport === 'tennis' ? 'selected' : ''}>Solo tennis</option>
        <option value="padel" ${sport === 'padel' ? 'selected' : ''}>Solo padel</option>
      </select></div>
    <div class="name-field"><label for="rich-messaggio">Messaggio (facoltativo)</label>
      <textarea id="rich-messaggio" maxlength="${MAX_MESSAGGIO}" placeholder="Per esempio: vorrei provare, che orari ci sono?"></textarea></div>
    <label class="privacy-row">
      <input type="checkbox" id="rich-privacy">
      <span>Acconsento al trattamento dei miei dati personali (nome, cognome, telefono, sport, messaggio) da parte del Tennis Club Nulvi, esclusivamente per essere contattato in merito a questa richiesta. I dati non saranno ceduti a terzi. Per esercitare i tuoi diritti puoi rivolgerti direttamente al circolo.</span>
    </label>
    <div class="form-error" id="rich-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm" id="rich-invia">Invia la richiesta</button></div>
  `);
  document.getElementById('rich-invia').addEventListener('click', () => inviaRichiestaContatto(utente ? utente.codice : ''));

  // Il +39 è già scritto accanto: se arriva anche col numero si toglie, se il numero è estero si nasconde
  document.getElementById('rich-telefono').addEventListener('input', function () {
    const senza39 = this.value.replace(/^\s*((\+|00)\s*39)?\s*/, '');
    if (senza39 !== this.value) this.value = senza39;
    this.parentElement.classList.toggle('estero', /^(\+|00)/.test(senza39));
    erroreTelefono('');
  });
}

function erroreTelefono(testo) {
  document.getElementById('rich-telefono-errore').textContent = testo;
  document.getElementById('rich-telefono').setAttribute('aria-invalid', testo ? 'true' : 'false');
}

async function inviaRichiestaContatto(codiceOspite) {
  const errorEl = document.getElementById('rich-error');
  const btn = document.getElementById('rich-invia');
  const nome = (document.getElementById('rich-nome').value || '').trim();
  const cognome = (document.getElementById('rich-cognome').value || '').trim();
  const campoTelefono = document.getElementById('rich-telefono');
  const telefono = campoTelefono.value.trim();
  const sport = document.getElementById('rich-sport').value;
  const messaggio = (document.getElementById('rich-messaggio').value || '').trim();
  const privacy = document.getElementById('rich-privacy').checked;

  if (!nome || !cognome || !telefono) {
    errorEl.textContent = 'Nome, cognome e telefono sono obbligatori.';
    return;
  }
  const { numero, errore } = leggiTelefono(telefono);
  if (errore) {
    errorEl.textContent = '';
    erroreTelefono(errore);
    campoTelefono.focus();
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
      nome, cognome, telefono: numero, sport, messaggio,
      privacy_ok: privacy,
      codice_ospite_originale: codiceOspite || null
    });
    if (!ok || !data.success) throw new Error(data.error || 'Invio non riuscito.');

    apriFinestra(`
      <div class="empty-msg">${ico('ok')}<b>${data.gia_presente ? 'Abbiamo già la tua richiesta' : 'Richiesta inviata'}</b>Una persona del direttivo ti ricontatta al numero che hai lasciato.</div>
      <div class="modal-actions"><button class="btn-confirm" id="rich-ok">Fatto</button></div>`);
    document.getElementById('rich-ok').addEventListener('click', closeModal);
  } catch (e) {
    errorEl.textContent = e instanceof TypeError ? 'Connessione assente: la richiesta non è partita. Riprova.' : e.message;
    btn.disabled = false;
    btn.textContent = 'Invia la richiesta';
  }
}
