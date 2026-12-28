// ============================================================
// admin-keybox.js — Gestione codici Key Box (admin)
// ============================================================
// Durante la giornata i codici non cambiano. Quello nuovo si prepara qui e parte da solo
// il mattino dopo, a campo chiuso; se non si prepara niente resta quello di adesso.
// Lo decide il database (get_keybox_gestione e prepara_keybox).
// ============================================================

import { state } from './state.js';
import { showToast, escapeHtml } from './utils.js';
import { apriFinestra } from './finestre.js';
import { gestioneKeybox } from './api.js';

const CAMPI = { tennis: 'Tennis', padel: 'Padel' };
const giorno = quando => new Date(quando).toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long' });
const riga = (titolo, codice) => '<div class="codice-riga"><b>' + titolo + '</b><span class="numero">' + escapeHtml(codice || '—') + '</span></div>';

export async function openKeyboxManagement() {
  const { ok, data, errore } = await gestioneKeybox(state.loggedUser.accessToken);
  if (ok) disegna(data); else showToast(errore);
}

function disegna(codici, errore = '') {
  const foglio = apriFinestra(`
    <h2>Codici Key Box</h2>
    <p class="meta">Durante la giornata il codice non cambia: quello nuovo vale da ${giorno(codici.prossimo)}. Ricordati di cambiarlo anche sulla cassetta, a campo chiuso.</p>
    ${Object.keys(CAMPI).map(campo => {
      const c = codici[campo];
      return '<h3>' + CAMPI[campo] + '</h3>' + riga('In uso adesso', c.adesso) + (c.nuovo
        ? riga('Da ' + giorno(c.dal), c.nuovo) + `<button class="clean-btn keybox-annulla" data-annulla="${campo}">Annulla il cambio</button>`
        : `<div class="name-field"><label for="keybox-${campo}">Codice nuovo</label>
            <input id="keybox-${campo}" class="codice-campo" type="text" maxlength="10" autocomplete="off"></div>`);
    }).join('')}
    <div class="form-error" id="keybox-error" role="alert">${escapeHtml(errore)}</div>
    ${codici.tennis.nuovo && codici.padel.nuovo ? '' : '<div class="modal-actions"><button class="btn-confirm" id="keybox-save">Prepara il cambio</button></div>'}
  `);
  foglio.querySelectorAll('[data-annulla]').forEach(b => b.addEventListener('click', () => salva(b, codici, { [b.dataset.annulla]: '' }, 'Cambio annullato')));
  const tasto = foglio.querySelector('#keybox-save');
  if (tasto) tasto.addEventListener('click', () => {
    const nuovi = {};
    Object.keys(CAMPI).forEach(campo => {
      const valore = (foglio.querySelector('#keybox-' + campo) || {}).value;
      if (valore && valore.trim()) nuovi[campo] = valore.trim();
    });
    if (Object.keys(nuovi).length) salva(tasto, codici, nuovi, 'Cambio preparato');
    else foglio.querySelector('#keybox-error').textContent = 'Scrivi il codice nuovo. Se lasci vuoto resta quello di adesso.';
  });
}

// cambi: { tennis: codice, padel: codice }, vuoto per annullare. Alla fine ridisegna quello che c'è davvero nel database
async function salva(tasto, codici, cambi, fatto) {
  tasto.disabled = true;
  const errori = [];
  for (const campo in cambi) {
    const { ok, data, errore } = await gestioneKeybox(state.loggedUser.accessToken, { campo, codice: cambi[campo] });
    if (ok) codici = data; else errori.push(errore);
  }
  if (!tasto.isConnected) return;
  disegna(codici, errori.join(' '));
  if (!errori.length) showToast(fatto);
}
