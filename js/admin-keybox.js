// ============================================================
// admin-keybox.js — Gestione codici Key Box (admin)
// ============================================================

import { state } from './state.js';
import { showToast, escapeHtml } from './utils.js';
import { apriFinestra, closeModal } from './finestre.js';
import { loadKeyboxCodes, loadKeyboxInUso, updateKeybox } from './api.js';
import { renderSlots } from './slots.js';

// Con una partita in corso o che inizia entro un'ora chi gioca ha già il codice: finché non finisce non si cambia.
// Ogni campo per conto suo; il controllo che conta è sul server (api/update-keybox.js)
const attesa = fino => fino
  ? '<p class="blocco">C\'è una partita in corso o che sta per iniziare: potrai cambiarlo dalle '
    + new Date(fino).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }) + '.</p>'
  : '';

export async function openKeyboxManagement() {
  const token = state.loggedUser.accessToken;
  const [keybox, inUso] = await Promise.all([loadKeyboxCodes(token), loadKeyboxInUso(token)]);
  state.keyboxCodeTennis = keybox.tennis;
  state.keyboxCodePadel = keybox.padel;

  apriFinestra(`
    <h2>Codici Key Box</h2>
    <p class="meta">I tesserati in campo vedono il codice da un'ora prima alla fine della partita. L'amministratore lo vede sempre.</p>
    <div class="name-field">
      <label for="keybox-input-tennis">Tennis</label>
      <input id="keybox-input-tennis" class="codice-campo" type="text" autocomplete="off" value="${escapeHtml(state.keyboxCodeTennis || '')}" ${inUso.tennis ? 'readonly' : ''}>
      ${attesa(inUso.tennis)}
    </div>
    <div class="name-field">
      <label for="keybox-input-padel">Padel</label>
      <input id="keybox-input-padel" class="codice-campo" type="text" autocomplete="off" value="${escapeHtml(state.keyboxCodePadel || '')}" ${inUso.padel ? 'readonly' : ''}>
      ${attesa(inUso.padel)}
    </div>
    <div class="form-error" id="keybox-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm" id="keybox-save" ${inUso.tennis && inUso.padel ? 'disabled' : ''}>Salva i codici</button></div>
  `);
  document.getElementById('keybox-save').addEventListener('click', handleUpdateKeybox);
}

async function handleUpdateKeybox() {
  const errorEl = document.getElementById('keybox-error');
  const nuovoCodiceTennis = document.getElementById('keybox-input-tennis').value.trim();
  const nuovoCodicePadel = document.getElementById('keybox-input-padel').value.trim();
  const saveBtn = document.getElementById('keybox-save');

  if (!nuovoCodiceTennis || !nuovoCodicePadel) {
    errorEl.textContent = 'Entrambi i codici sono obbligatori.';
    return;
  }
  if (!state.loggedUser || !state.loggedUser.accessToken) {
    errorEl.textContent = 'Sessione scaduta. Esci e rientra con il PIN.';
    return;
  }
  if (!state.adminMode) {
    errorEl.textContent = 'Accendi prima la modalità amministratore.';
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = 'Salvo…';
  errorEl.textContent = '';

  const { ok, data } = await updateKeybox(nuovoCodiceTennis, nuovoCodicePadel, state.loggedUser.accessToken);

  if (!ok) {
    errorEl.textContent = data.error || 'Non riesco a salvare i codici. Riprova.';
    saveBtn.disabled = false;
    saveBtn.textContent = 'Salva i codici';
    return;
  }
  state.keyboxCodeTennis = data.codice_keybox_tennis;
  state.keyboxCodePadel = data.codice_keybox_padel;
  showToast('Codici salvati');
  closeModal();
  renderSlots();
}
