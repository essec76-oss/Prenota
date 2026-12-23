// js/admin-users.js — Gestione Utenti: lista, crea, modifica, elimina, reset PIN
import { loadAdminUsers, resetUserPin, adminCreateUser, adminUpdateUser, adminDeleteUser, anteprimaLivello } from './api.js';
import { state } from './state.js';
import { showToast, closeModal, escapeHtml } from './utils.js';

// Esistono solo i tesserati: il livello (Light…Gold) si calcola da inizio e scadenza
const TABELLA = 'Tesserati';
const TIPO = 'tesserato';

let currentTipo = 'tesserato'; // 'tesserato' | 'crea'
let currentUsers = [];

function token() {
  return state.loggedUser && state.loggedUser.accessToken;
}

export async function openUserManagement() {
  const root = document.getElementById('modal-root');
  if (!root) { console.error('modal-root non trovato'); return; }

  root.innerHTML = `
    <div class="overlay" id="overlay">
      <div class="modal" role="dialog" aria-modal="true" style="max-width:1160px;">
        <h2>👥 Gestione Utenti</h2>
        <p class="modal-subtitle">Crea, modifica o elimina tesserati. Il livello si calcola da inizio e scadenza. Il reset PIN fa scegliere un nuovo PIN al prossimo login.</p>
        <div class="user-modal-tabs">
          <button class="tab-btn" id="tab-tesserato">⭐ Tesserati</button>
          <button class="tab-btn" id="tab-crea">➕ Crea nuovo</button>
        </div>
        <div id="admin-users-container"><p>Caricamento utenti…</p></div>
        <div class="modal-actions" style="margin-top:16px;">
          <button class="btn-cancel" id="admin-users-close" style="width:100%;">Chiudi</button>
        </div>
      </div>
    </div>`;

  document.getElementById('tab-tesserato').addEventListener('click', () => switchTab('tesserato'));
  document.getElementById('tab-crea').addEventListener('click', () => switchTab('crea'));
  document.getElementById('admin-users-close').addEventListener('click', closeModal);
  document.getElementById('overlay').addEventListener('click', e => {
    if (e.target.id === 'overlay') closeModal();
  });

  switchTab('tesserato');
}

function switchTab(tab) {
  currentTipo = tab;
  ['tesserato', 'crea'].forEach(t => {
    const b = document.getElementById('tab-' + t);
    if (b) b.classList.toggle('active', t === tab);
  });
  if (tab === 'crea') renderCreateForm('tesserato');
  else caricaEmostra();
}

async function caricaEmostra() {
  const container = document.getElementById('admin-users-container');
  if (!container) return;
  container.innerHTML = '<p>Caricamento utenti…</p>';
  try {
    const t = token();
    if (!t) throw new Error('Sessione non valida. Rientra in modalità admin.');
    const users = await loadAdminUsers(t);
    currentUsers = Array.isArray(users) ? users : [];
    renderUsersTable(container, currentUsers);
  } catch (err) {
    console.error('Errore caricamento utenti:', err);
    container.innerHTML = '<p class="error">Errore: ' + escapeHtml(err.message) + '</p>';
  }
}

// ---------- Helper sport e date ----------
function sportValue(u) {
  const t = !!u.is_tennis_member, p = !!u.is_padel_member;
  if (t && p) return 'both';
  if (t) return 'tennis';
  if (p) return 'padel';
  return 'both';
}

function sportLabel(u) {
  const t = !!u.is_tennis_member, p = !!u.is_padel_member;
  if (t && p) return '🎾 Tennis + 🏸 Padel';
  if (t) return '🎾 Tennis';
  if (p) return '🏸 Padel';
  return '❌ Nessuno';
}

function fmtData(iso) {
  return iso ? iso.split('-').reverse().join('/') : 'Nessuna';
}

// Periodo del rinnovo: la tessera scade sempre il 31 dicembre.
// Da novembre si rinnova per l'anno dopo (dal 1° gennaio), negli altri mesi
// per l'anno in corso a partire da oggi, così il livello conta i mesi effettivi.
function periodoRinnovo() {
  const oggi = oggiRoma();
  const anno = Number(oggi.slice(0, 4)) + (Number(oggi.slice(5, 7)) >= 11 ? 1 : 0);
  const capodanno = anno + '-01-01';
  return { anno, data_inizio: oggi > capodanno ? oggi : capodanno, scadenza: anno + '-12-31' };
}

// ---------- Lista ----------
function renderUsersTable(container, users) {
  if (!users.length) {
    container.innerHTML = '<p>Nessun utente trovato.</p>';
    return;
  }
  // Il pulsante «Rinnova» compare solo a chi non ha ancora la tessera fino alla nuova scadenza
  const rinnovo = periodoRinnovo();
  const oggi = oggiRoma();
  const rows = users.map(u => `
    <tr>
      <td class="u-nome">${escapeHtml(u.nome || '')} ${escapeHtml(u.cognome || '')}</td>
      <td class="u-livello">${escapeHtml(u.livello || '—')}</td>
      <td class="u-codice">${escapeHtml(u.codice || '')}</td>
      <td class="u-sport">${sportLabel(u)}</td>
      <td class="u-data" data-voce="Inizio">${fmtData(u.data_inizio)}</td>
      <td class="u-data${u.scadenza && u.scadenza < oggi ? ' u-scaduta' : ''}" data-voce="Scadenza">${fmtData(u.scadenza)}</td>
      <td class="u-pin" data-voce="PIN" title="${u.pin_set ? 'PIN impostato' : 'PIN non impostato'}">${u.pin_set ? '✅' : '⚠️'}</td>
      <td class="u-azioni">
        ${u.scadenza && u.scadenza < rinnovo.scadenza
          ? `<button class="btn-renew-user" data-id="${escapeHtml(String(u.id))}">🔄 Rinnova ${rinnovo.anno}</button>` : ''}
        <button class="btn-edit-user" data-id="${escapeHtml(String(u.id))}">✏️ Modifica</button>
        <button class="btn-reset-pin" data-id="${escapeHtml(String(u.id))}">🔐 Reset PIN</button>
        <button class="btn-delete-user" data-id="${escapeHtml(String(u.id))}" title="Elimina" aria-label="Elimina">🗑️</button>
      </td>
    </tr>`).join('');

  container.innerHTML = `
    <table class="admin-users-table">
      <thead><tr><th>Nome</th><th>Livello</th><th>Codice</th><th>Sport</th><th>Inizio</th><th>Scadenza</th><th>PIN</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;

  container.querySelectorAll('.btn-renew-user').forEach(b =>
    b.addEventListener('click', () => handleRinnovo(b.dataset.id)));
  container.querySelectorAll('.btn-edit-user').forEach(b =>
    b.addEventListener('click', () => renderEditForm(b.dataset.id)));
  container.querySelectorAll('.btn-reset-pin').forEach(b =>
    b.addEventListener('click', () => handleResetPin(b.dataset.id)));
  container.querySelectorAll('.btn-delete-user').forEach(b =>
    b.addEventListener('click', () => handleDelete(b.dataset.id)));
}

// ---------- Form condiviso (creazione e modifica) ----------
function opt(val, label, sel) {
  return `<option value="${val}" ${sel === val ? 'selected' : ''}>${label}</option>`;
}

function campiForm(v) {
  return `
    <div class="name-field"><label for="f-nome">Nome *</label>
      <input id="f-nome" type="text" value="${escapeHtml(v.nome || '')}"></div>
    <div class="name-field"><label for="f-cognome">Cognome *</label>
      <input id="f-cognome" type="text" value="${escapeHtml(v.cognome || '')}"></div>
    <div class="name-field"><label for="f-sport">Sport</label>
      <select id="f-sport">
        ${opt('both', 'Tennis + Padel', v.sport)}${opt('tennis', 'Tennis', v.sport)}${opt('padel', 'Padel', v.sport)}
      </select></div>
    <div class="name-field"><label for="f-inizio">Inizio tessera${v.isEdit ? '' : ' *'}</label>
      <input id="f-inizio" type="date" value="${escapeHtml(v.data_inizio || '')}"></div>
    <div class="name-field"><label for="f-scadenza">Scadenza${v.isEdit ? ' (vuoto = nessuna)' : ' *'}</label>
      <input id="f-scadenza" type="date" value="${escapeHtml(v.scadenza || '')}"></div>
    <div id="f-livello" style="margin:6px 0 10px;">Livello: —</div>
    <div class="form-error" id="f-error" style="color:#c0392b;"></div>`;
}

function leggiCampi(tipo) {
  return {
    tipo,
    nome: document.getElementById('f-nome').value.trim(),
    cognome: document.getElementById('f-cognome').value.trim(),
    sport: document.getElementById('f-sport').value,
    data_inizio: document.getElementById('f-inizio').value || null,
    scadenza: document.getElementById('f-scadenza').value || null
  };
}

// Anteprima del livello mentre si scelgono le date (calcolo fatto dal server)
function collegaAnteprimaLivello() {
  const el = document.getElementById('f-livello');
  const inizio = document.getElementById('f-inizio');
  const scad = document.getElementById('f-scadenza');
  if (!el || !inizio || !scad) return;
  const aggiorna = async () => {
    const i = inizio.value, s = scad.value;
    if (!i || !s) { el.textContent = 'Livello: —'; return; }
    if (s < i) { el.textContent = 'Livello: — (la scadenza è prima dell\'inizio)'; return; }
    const l = await anteprimaLivello(i, s, token());
    el.innerHTML = 'Livello: <strong>' + escapeHtml(l || '—') + '</strong>';
  };
  inizio.addEventListener('change', aggiorna);
  scad.addEventListener('change', aggiorna);
  aggiorna();
}

function oggiRoma() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
}

function mostraErrore(msg) {
  const el = document.getElementById('f-error');
  if (el) el.textContent = msg;
  else showToast('❌ ' + msg);
}

// ---------- Creazione ----------
function renderCreateForm(tipo) {
  const container = document.getElementById('admin-users-container');
  if (!container) return;
  container.innerHTML = `
    <h3>➕ Nuovo tesserato</h3>
    ${campiForm({ tipo: TIPO, data_inizio: oggiRoma(), scadenza: oggiRoma().slice(0, 4) + '-12-31' })}
    <div class="modal-actions">
      <button class="btn-cancel" id="f-annulla">Annulla</button>
      <button class="btn-confirm" id="f-salva">💾 Crea utente</button>
    </div>`;

  collegaAnteprimaLivello();
  document.getElementById('f-annulla').addEventListener('click', () => switchTab('tesserato'));
  document.getElementById('f-salva').addEventListener('click', salvaCreazione);
}

async function salvaCreazione() {
  const v = leggiCampi(TIPO);
  if (!v.nome || !v.cognome) return mostraErrore('Nome e cognome sono obbligatori.');
  if (!v.data_inizio || !v.scadenza) return mostraErrore('Inizio e scadenza della tessera sono obbligatori.');
  if (v.scadenza < v.data_inizio) return mostraErrore('La scadenza non può essere prima dell\'inizio.');
  try {
    const { ok, data } = await adminCreateUser(v, token());
    if (!ok || !data.success) throw new Error(data.error || 'Creazione fallita');
    alert('Tesserato creato' + (data.livello ? ' (livello ' + data.livello + ')' : '') + '.\n\nCodice di accesso: ' + data.codice + '\n\nComunicalo all\'utente.');
    switchTab(TIPO);
  } catch (err) {
    mostraErrore(err.message);
  }
}

// ---------- Modifica ----------
function renderEditForm(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!u) return showToast('Utente non trovato');
  const container = document.getElementById('admin-users-container');
  container.innerHTML = `
    <h3>✏️ Modifica ${escapeHtml(u.codice || '')}</h3>
    ${campiForm({
      tipo: currentTipo, isEdit: true,
      nome: u.nome, cognome: u.cognome, sport: sportValue(u),
      data_inizio: u.data_inizio, scadenza: u.scadenza
    })}
    <div class="modal-actions">
      <button class="btn-cancel" id="f-annulla">Annulla</button>
      <button class="btn-confirm" id="f-salva">💾 Salva modifiche</button>
    </div>`;
  collegaAnteprimaLivello();
  document.getElementById('f-annulla').addEventListener('click', caricaEmostra);
  document.getElementById('f-salva').addEventListener('click', () => salvaModifica(u.id));
}

async function salvaModifica(id) {
  const v = leggiCampi(TIPO);
  if (!v.nome || !v.cognome) return mostraErrore('Nome e cognome sono obbligatori.');
  if (v.data_inizio && v.scadenza && v.scadenza < v.data_inizio) return mostraErrore('La scadenza non può essere prima dell\'inizio.');
  try {
    const { ok, data } = await adminUpdateUser({
      id, tipo: TIPO,
      nome: v.nome, cognome: v.cognome, sport: v.sport,
      data_inizio: v.data_inizio, scadenza: v.scadenza
    }, token());
    if (!ok || !data.success) throw new Error(data.error || 'Modifica fallita');
    showToast('✅ Utente aggiornato.');
    caricaEmostra();
  } catch (err) {
    mostraErrore(err.message);
  }
}

// ---------- Rinnovo tessera ----------
async function handleRinnovo(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!u) return showToast('Utente non trovato');
  const { data_inizio, scadenza } = periodoRinnovo();
  const livello = await anteprimaLivello(data_inizio, scadenza, token());
  if (!confirm(`Rinnovare la tessera di ${u.nome} ${u.cognome}?\n\nDal ${fmtData(data_inizio)} al ${fmtData(scadenza)}${livello ? ` (livello ${livello})` : ''}.`)) return;
  try {
    const { ok, data } = await adminUpdateUser({
      id: u.id, tipo: TIPO,
      nome: u.nome, cognome: u.cognome, sport: sportValue(u),
      data_inizio, scadenza
    }, token());
    if (!ok || !data.success) throw new Error(data.error || 'Rinnovo fallito');
    showToast('✅ Tessera rinnovata fino al ' + fmtData(scadenza) + '.');
    caricaEmostra();
  } catch (err) {
    showToast('❌ ' + err.message);
  }
}

// ---------- Eliminazione ----------
async function handleDelete(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  const label = u ? `${u.nome} ${u.cognome} (${u.codice})` : id;
  if (!confirm(`Eliminare definitivamente ${label}?\n\nL'operazione non si può annullare.`)) return;
  try {
    const { ok, data } = await adminDeleteUser(id, TIPO, token());
    if (!ok || !data.success) throw new Error(data.error || 'Eliminazione fallita');
    showToast('🗑️ Utente eliminato.');
    caricaEmostra();
  } catch (err) {
    showToast('❌ ' + err.message);
  }
}

// ---------- Reset PIN (invariato) ----------
async function handleResetPin(userId) {
  const u = currentUsers.find(x => String(x.id) === String(userId));
  const label = u ? ((u.nome || '') + ' ' + (u.cognome || '')).trim() : userId;
  if (!confirm('Vuoi resettare il PIN di ' + label + '?\n\nL\'utente dovrà scegliere un nuovo PIN al prossimo login.')) {
    return;
  }
  try {
    const t = token();
    if (!t) throw new Error('Sessione non valida.');
    const ok = await resetUserPin(TABELLA, userId, t);
    if (!ok) throw new Error('Reset fallito');
    showToast('✅ PIN resettato con successo.');
    await caricaEmostra();
  } catch (err) {
    console.error('Errore reset PIN:', err);
    showToast('❌ Errore reset PIN: ' + err.message);
  }
}
