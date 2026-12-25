// js/admin-users.js — Tesserati. L'admin: elenco, nuovo, rinnova, modifica, elimina, reset PIN.
// Il direttivo: elenco senza codici né PIN, nuovo e rinnova (lo decide api/create-user.js)
import { loadAdminUsers, resetUserPin, adminCreateUser, adminUpdateUser, adminDeleteUser, anteprimaLivello } from './api.js';
import { state } from './state.js';
import { LINK_APP } from './config.js';
import { showToast, escapeHtml, ico, copiaTesto } from './utils.js';
import { renderTesseratoExpiry } from './ui.js';
import { renderSlots } from './slots.js';
import { apriFinestra, closeModal, conferma } from './finestre.js';
import { leggiTelefono } from './richieste-contatto.js';
import { saluto, chatWhatsApp, tastiContatto, collegaCopia } from './contatti.js';

// Esistono solo i tesserati: il livello (Light…Gold) si calcola da inizio e scadenza
const TABELLA = 'Tesserati';
const TIPO = 'tesserato';

let currentTipo = 'tesserato'; // 'tesserato' | 'crea'
let currentUsers = [];

const admin = () => !!state.loggedUser && state.loggedUser.is_admin === true;

function token() {
  return state.loggedUser && state.loggedUser.accessToken;
}

// dopo: cosa mostrare al posto dell'elenco (per esempio il modulo di modifica)
export function openUserManagement(dopo) {
  apriFinestra(`
    <h2>Tesserati</h2>
    ${admin() ? '' : '<p class="meta">Per correggere i dati, azzerare un PIN o ritrovare un codice serve l\'admin.</p>'}
    <div class="scelta"${admin() ? ' style="margin-top:14px;"' : ''}>
      <button id="tab-tesserato">Elenco</button>
      <button id="tab-crea">Nuovo</button>
    </div>
    <div id="admin-users-container"></div>
  `, {
    classe: 'pagina', larga: admin() ? 0 : 820,
    // dal modulo si torna all'elenco, dall'elenco si chiude
    annulla: () => { const indietro = document.getElementById('f-annulla'); if (indietro) indietro.click(); else closeModal(); }
  });

  document.getElementById('tab-tesserato').addEventListener('click', () => switchTab('tesserato'));
  document.getElementById('tab-crea').addEventListener('click', () => switchTab('crea'));
  if (typeof dopo === 'function') dopo(); else switchTab('tesserato');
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
  container.innerHTML = '<div class="user-list-empty">Carico i tesserati…</div>';
  try {
    const t = token();
    if (!t) throw new Error('Sessione scaduta. Esci e rientra con il PIN.');
    const users = await loadAdminUsers(t, !admin());
    currentUsers = Array.isArray(users) ? users : [];
    (admin() ? renderUsersTable : renderElenco)(container, currentUsers);
  } catch (err) {
    console.error('Errore caricamento utenti:', err);
    container.innerHTML = '<p class="form-error">' + (err instanceof TypeError ? 'Connessione assente. Riprova.' : escapeHtml(err.message)) + '</p>';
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
  if (t && p) return 'Tennis e padel';
  if (t) return 'Tennis';
  if (p) return 'Padel';
  return 'Nessuno';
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
// Sul PC il numero sta sotto al nome; sul telefono è nella scheda dei tre puntini, con Chiama e WhatsApp
function numeroSotto(u) {
  const chat = chatWhatsApp(u.telefono, saluto(u.nome || ''));
  return !u.telefono ? '' : chat ? `<a class="u-telefono" href="${chat}" target="_blank" rel="noopener" title="Scrivi su WhatsApp">${escapeHtml(u.telefono)}</a>` : `<span class="u-telefono">${escapeHtml(u.telefono)}</span>`;
}

const etichette = u => (u.attivo === false ? ' <span class="stato respinta">Non attivo</span>' : '')
  + (u.is_direttivo ? ' <span class="stato">Direttivo</span>' : '');

function renderUsersTable(container, users) {
  if (!users.length) {
    container.innerHTML = '<div class="user-list-empty">Ancora nessun tesserato.</div>';
    return;
  }
  // Il pulsante «Rinnova» compare solo a chi non ha ancora la tessera fino alla nuova scadenza
  const rinnovo = periodoRinnovo();
  const oggi = oggiRoma();
  const rows = users.map(u => `
    <tr>
      <td class="u-nome">${escapeHtml(u.nome || '')} ${escapeHtml(u.cognome || '')}${etichette(u)}${numeroSotto(u)}</td>
      <td class="u-livello">${escapeHtml(u.livello || '—')}</td>
      <td class="u-codice">${escapeHtml(u.codice || '')}</td>
      <td class="u-sport">${sportLabel(u)}</td>
      <td class="u-data u-inizio" data-voce="Dal">${fmtData(u.data_inizio)}</td>
      <td class="u-data${u.scadenza && u.scadenza < oggi ? ' u-scaduta' : ''}" data-voce="${!u.scadenza ? 'Scadenza:' : u.scadenza < oggi ? 'Scaduta il' : 'Scade il'}">${fmtData(u.scadenza)}</td>
      <td class="u-pin" data-voce="PIN" >${u.pin_set ? 'Impostato' : 'Da scegliere'}</td>
      <td class="u-azioni">
        ${u.scadenza && u.scadenza < rinnovo.scadenza
          ? `<button class="btn-renew-user" data-id="${escapeHtml(String(u.id))}">Rinnova ${rinnovo.anno}</button>` : ''}
        <button class="btn-edit-user" data-id="${escapeHtml(String(u.id))}">Modifica</button>
        <button class="btn-reset-pin" data-id="${escapeHtml(String(u.id))}">Reset PIN</button>
        <button class="btn-delete-user" data-id="${escapeHtml(String(u.id))}" title="Elimina" aria-label="Elimina ${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}">${ico('cestino')}</button>
        <button class="btn-altro" data-id="${escapeHtml(String(u.id))}" aria-label="Altro per ${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}">${ico('altro')}</button>
      </td>
    </tr>`).join('');

  container.innerHTML = `
    <table class="admin-users-table">
      <thead><tr><th>Nome</th><th>Livello</th><th>Codice ID</th><th>Sport</th><th>Inizio</th><th>Scadenza</th><th>PIN</th><th></th></tr></thead>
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
  container.querySelectorAll('.btn-altro').forEach(b =>
    b.addEventListener('click', () => apriScheda(b.dataset.id)));
}

// Quello che vede il direttivo: chi c'è, fino a quando, e «Rinnova» per chi si può rinnovare
function renderElenco(container, users) {
  const rinnovo = periodoRinnovo();
  const scaduta = u => u.scadenza && u.scadenza < oggiRoma();
  container.innerHTML = '<div class="lista-piena">' + users.map(u => `
    <div class="persona">
      <span class="riga-testo"><b>${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}${etichette(u)}</b>
        <small>${sportLabel(u)}${u.livello ? ', livello ' + escapeHtml(u.livello) : ''}</small>
        <small${scaduta(u) ? ' class="u-scaduta"' : ''}>${u.scadenza ? (scaduta(u) ? 'Scaduta il ' : 'Scade il ') + fmtData(u.scadenza) : 'Non scade'}</small></span>
      ${u.attivo !== false && u.scadenza && u.scadenza < rinnovo.scadenza
        ? `<button class="pillola" data-rinnova="${escapeHtml(String(u.id))}">Rinnova ${rinnovo.anno}</button>` : ''}
      <button class="btn-altro" data-id="${escapeHtml(String(u.id))}" aria-label="Telefono e dettagli di ${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}">${ico('altro')}</button>
    </div>`).join('') + '</div>';
  container.querySelectorAll('[data-rinnova]').forEach(b => b.addEventListener('click', () => handleRinnovo(b.dataset.rinnova)));
  container.querySelectorAll('.btn-altro').forEach(b => b.addEventListener('click', () => apriScheda(b.dataset.id)));
}

// I tre puntini aprono la scheda del tesserato: come contattarlo e, per l'admin, tutto il resto
function apriScheda(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!u) return;
  const dati = [u.attivo === false && 'Account non attivo', u.is_direttivo && 'Direttivo', sportLabel(u), u.livello && 'livello ' + u.livello, u.data_inizio && 'dal ' + fmtData(u.data_inizio)].filter(Boolean).join(', ');
  const foglio = apriFinestra(`
    <h2>${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}</h2>
    <p class="meta">${escapeHtml(dati)}.${admin() ? ' Codice ID: ' + escapeHtml(u.codice || '') : ''}<br>${escapeHtml(u.telefono || 'Senza telefono: ' + (admin() ? 'aggiungilo con «Modifica».' : 'lo aggiunge l\'admin.'))}</p>
    ${tastiContatto(u.telefono, saluto(u.nome || ''))}
    ${admin() ? `<div class="lista-piena">
      <button class="riga" data-fai="modifica">${ico('modifica')}<span class="riga-testo"><b>Modifica</b><small>Nome, telefono, sport, tessera e permessi</small></span></button>
      <button class="riga" data-fai="pin">${ico('pin')}<span class="riga-testo"><b>Reset PIN</b><small>${u.pin_set ? 'Ne sceglierà uno nuovo al prossimo accesso' : 'Non ha ancora scelto il PIN'}</small></span></button>
      <button class="riga" data-fai="elimina" style="color:var(--pericolo);">${ico('cestino')}<span class="riga-testo"><b>Elimina</b></span></button>
    </div>` : ''}`, { annulla: openUserManagement });
  collegaCopia(foglio);
  const poiElenco = azione => async () => { if (await azione(id)) openUserManagement(); };
  const fai = { modifica: () => openUserManagement(() => renderEditForm(id)), pin: poiElenco(handleResetPin), elimina: poiElenco(handleDelete) };
  foglio.querySelectorAll('[data-fai]').forEach(b => b.addEventListener('click', fai[b.dataset.fai]));
}

// ---------- Form condiviso (creazione e modifica) ----------
function opt(val, label, sel) {
  return `<option value="${val}" ${sel === val ? 'selected' : ''}>${label}</option>`;
}

function interruttore(id, titolo, testo, acceso, fermo) {
  return `<label class="riga" for="${id}"><span class="riga-testo"><b>${titolo}</b><small>${testo}</small></span>
    <input type="checkbox" role="switch" class="interruttore" id="${id}"${acceso ? ' checked' : ''}${fermo ? ' disabled' : ''}></label>`;
}

// Un permesso che il database non ha detto non si mostra, così salvando non si cambia per sbaglio
function campiPermessi(v) {
  const righe = (typeof v.is_direttivo === 'boolean' ? interruttore('f-direttivo', 'Direttivo', 'Lavora le richieste, crea e rinnova le tessere, può prenotare i tornei', v.is_direttivo) : '')
    + (typeof v.attivo === 'boolean' ? interruttore('f-attivo', 'Account attivo', v.is_admin ? 'Un admin non si può disattivare dall\'app'
      : 'Se lo spegni non entra e non prenota. Le prenotazioni già fatte restano', v.attivo, v.is_admin) : '');
  return righe && '<div class="permessi">' + righe + '</div>';
}

function campiForm(v) {
  return `
    <div class="name-field"><label for="f-nome">Nome</label>
      <input id="f-nome" type="text" value="${escapeHtml(v.nome || '')}"></div>
    <div class="name-field"><label for="f-cognome">Cognome</label>
      <input id="f-cognome" type="text" value="${escapeHtml(v.cognome || '')}"></div>
    <div class="name-field"><label for="f-telefono">Telefono${v.isEdit ? ' (facoltativo)' : ''}</label>
      <input id="f-telefono" type="tel" autocomplete="off" value="${escapeHtml(v.telefono || '')}"></div>
    <div class="name-field"><label for="f-sport">Sport</label>
      <select id="f-sport">
        ${opt('both', 'Tennis e padel', v.sport)}${opt('tennis', 'Tennis', v.sport)}${opt('padel', 'Padel', v.sport)}
      </select></div>
    <div class="name-field"><label for="f-inizio">Inizio tessera</label>
      <input id="f-inizio" type="date" value="${escapeHtml(v.data_inizio || '')}"></div>
    <div class="name-field"><label for="f-scadenza">Scadenza${v.isEdit ? ' (lasciala vuota se non scade)' : ''}</label>
      <input id="f-scadenza" type="date" value="${escapeHtml(v.scadenza || '')}"></div>
    <div class="anteprima-livello" id="f-livello"></div>
    ${campiPermessi(v)}
    <div class="form-error" id="f-error" role="alert"></div>`;
}

function leggiCampi(tipo) {
  const acceso = id => { const el = document.getElementById(id); return el && !el.disabled ? el.checked : undefined; };
  return {
    tipo,
    nome: document.getElementById('f-nome').value.trim(),
    cognome: document.getElementById('f-cognome').value.trim(),
    telefono: document.getElementById('f-telefono').value.trim(),
    sport: document.getElementById('f-sport').value,
    data_inizio: document.getElementById('f-inizio').value || null,
    scadenza: document.getElementById('f-scadenza').value || null,
    is_direttivo: acceso('f-direttivo'),
    attivo: acceso('f-attivo')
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
    if (!i || !s) { el.textContent = ''; return; }
    if (s < i) { el.textContent = 'La scadenza è prima dell\'inizio.'; return; }
    const l = await anteprimaLivello(i, s, token());
    el.innerHTML = l ? 'Con queste date il livello è <strong>' + escapeHtml(l) + '</strong>.' : '';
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
  else showToast(msg);
}

// ---------- Creazione ----------
// Una tessera nuova dura fino al 31 dicembre; da novembre vale già per l'anno dopo, come i rinnovi
function datiNuovo() {
  const { data_inizio, scadenza } = periodoRinnovo();
  return { tipo: TIPO, data_inizio, scadenza };
}

const tastiNuovo = `
    <div class="modal-actions">
      <button class="btn-cancel" id="f-annulla">Annulla</button>
      <button class="btn-confirm" id="f-salva">Crea tesserato</button>
    </div>`;

function renderCreateForm(tipo) {
  const container = document.getElementById('admin-users-container');
  if (!container) return;
  // Il permesso Direttivo lo dà solo l'admin
  container.innerHTML = `
    ${campiForm({ ...datiNuovo(), is_direttivo: admin() ? false : undefined })}${tastiNuovo}`;

  collegaAnteprimaLivello();
  document.getElementById('f-annulla').addEventListener('click', () => switchTab('tesserato'));
  document.getElementById('f-salva').addEventListener('click', async () => { if (await salvaCreazione(creaDaAdmin)) switchTab(TIPO); });
}

async function creaDaAdmin(v) {
  const { ok, data } = await adminCreateUser(v, token());
  if (!ok || !data.success) throw new Error(data.error || 'Creazione fallita');
  return data;
}

// Risponde true se il tesserato è stato creato. crea: la chiamata al server, che risponde con codice e livello
async function salvaCreazione(crea) {
  const v = leggiCampi(TIPO);
  if (!v.nome || !v.cognome || !v.telefono) return mostraErrore('Nome, cognome e telefono sono obbligatori.');
  const { errore } = leggiTelefono(v.telefono);
  if (errore) return mostraErrore(errore);
  if (!v.data_inizio || !v.scadenza) return mostraErrore('Inizio e scadenza della tessera sono obbligatori.');
  if (v.scadenza < v.data_inizio) return mostraErrore('La scadenza non può essere prima dell\'inizio.');
  const btn = document.getElementById('f-salva');
  btn.disabled = true; // un doppio tocco creerebbe due tessere
  try {
    const { codice, livello } = await crea(v);
    const messaggio = 'Ciao ' + v.nome + ', la tua tessera del Tennis Club Nulvi è pronta.\nApri ' + LINK_APP + ' ed entra con questo codice: '
      + codice + '\nAl primo accesso scegli un PIN di 6 cifre.';
    const chat = chatWhatsApp(v.telefono, messaggio);
    const copia = await conferma({
      titolo: v.nome + ' ' + v.cognome + ' è tesserato',
      testo: (livello ? 'Livello ' + livello + '. ' : '') + 'Questo è il codice per entrare: mandaglielo, al primo accesso sceglierà il PIN.'
        + (admin() ? '' : ' Copialo adesso: dopo lo vede solo l\'admin.'),
      extra: '<span class="codice-grande" style="font-size:21px;letter-spacing:.02em;">' + escapeHtml(codice) + '</span>'
        + (chat ? '<a class="btn-confirm" id="manda-whatsapp" target="_blank" rel="noopener" href="' + chat + '">Manda su WhatsApp</a>' : ''),
      si: 'Copia il codice', no: 'Chiudi'
    });
    if (copia) showToast(await copiaTesto(codice) ? 'Codice copiato' : 'Copia non riuscita');
    return true;
  } catch (err) {
    btn.disabled = false;
    mostraErrore(err instanceof TypeError ? 'Connessione assente. Riprova.' : err.message);
  }
}

// ---------- Da una richiesta di contatto (anche il direttivo) ----------
// chiama: le azioni di api/richieste.js su quella richiesta. I permessi non si danno da qui, quindi non si mostrano
export function tesseraDa(richiesta, chiama) {
  return new Promise(fine => {
    const chiudi = () => { closeModal(); fine(); };
    apriFinestra(`
      <h2>Nuova tessera</h2>
      <p class="meta">I dati arrivano dalla richiesta: controllali prima di creare.</p>
      ${campiForm({ ...datiNuovo(), nome: String(richiesta.nome || '').trim(), cognome: String(richiesta.cognome || '').trim(), telefono: richiesta.telefono, sport: richiesta.sport })}${tastiNuovo}
    `, { annulla: chiudi });
    collegaAnteprimaLivello();
    document.getElementById('f-annulla').addEventListener('click', chiudi);
    document.getElementById('f-salva').addEventListener('click', async () => {
      if (await salvaCreazione(v => chiama('tessera', v))) chiudi();
    });
  });
}

// Chi ha scritto è già tesserato: si propone il rinnovo. Risponde con la nuova scadenza, se è stato rinnovato
export async function rinnovoDa(u, chiama) {
  const nome = u.nome + ' ' + u.cognome;
  const info = (titolo, testo) => conferma({ titolo, testo, si: 'Ho capito', no: '' }).then(() => null);
  if (u.attivo === false) return info(nome + ' è già tesserato, ma non attivo', state.loggedUser.is_admin
    ? 'Per farlo rientrare apri Gestione, Tesserati, Modifica e riaccendi «Account attivo».' : 'Per farlo rientrare serve l\'admin.');
  if (!u.scadenza || u.scadenza >= periodoRinnovo().scadenza) {
    return info(nome + ' è già tesserato', u.scadenza ? 'La tessera è valida fino al ' + fmtData(u.scadenza) + '.' : 'La sua tessera non scade.');
  }
  return rinnova({
    titolo: nome + ' è già tesserato',
    prima: 'La tessera ' + (u.scadenza < oggiRoma() ? 'è scaduta il ' : 'scade il ') + fmtData(u.scadenza) + '. Rinnovo: dal ',
    salva: date => chiama('rinnova', date)
  });
}

// ---------- Modifica ----------
function renderEditForm(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!u) return showToast('Utente non trovato');
  const container = document.getElementById('admin-users-container');
  container.innerHTML = `
    <h3>Modifica ${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}</h3>
    ${campiForm({
      tipo: currentTipo, isEdit: true,
      nome: u.nome, cognome: u.cognome, telefono: u.telefono, sport: sportValue(u),
      data_inizio: u.data_inizio, scadenza: u.scadenza,
      is_direttivo: u.is_direttivo, attivo: u.attivo, is_admin: u.is_admin
    })}
    <div class="modal-actions">
      <button class="btn-cancel" id="f-annulla">Annulla</button>
      <button class="btn-confirm" id="f-salva">Salva</button>
    </div>`;
  collegaAnteprimaLivello();
  document.getElementById('f-annulla').addEventListener('click', () => switchTab('tesserato'));
  document.getElementById('f-salva').addEventListener('click', () => salvaModifica(u.id));
}

async function salvaModifica(id) {
  const v = leggiCampi(TIPO);
  if (!v.nome || !v.cognome) return mostraErrore('Nome e cognome sono obbligatori.');
  const { errore } = v.telefono ? leggiTelefono(v.telefono) : {};
  if (errore) return mostraErrore(errore);
  if (v.data_inizio && v.scadenza && v.scadenza < v.data_inizio) return mostraErrore('La scadenza non può essere prima dell\'inizio.');
  try {
    const { ok, data } = await adminUpdateUser({
      id, tipo: TIPO,
      nome: v.nome, cognome: v.cognome, telefono: v.telefono, sport: v.sport,
      data_inizio: v.data_inizio, scadenza: v.scadenza,
      is_direttivo: v.is_direttivo, attivo: v.attivo
    }, token());
    if (!ok || !data.success) throw new Error(data.error || 'Modifica fallita');
    showToast('Modifiche salvate');
    seMia(id, v.scadenza);
    caricaEmostra();
  } catch (err) {
    mostraErrore(err.message);
  }
}

// ---------- Rinnovo tessera ----------
async function handleRinnovo(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!u) return showToast('Utente non trovato');
  const salva = async date => {
    const { ok, data } = admin()
      ? await adminUpdateUser({ id: u.id, tipo: TIPO, nome: u.nome, cognome: u.cognome, sport: sportValue(u), ...date }, token())
      : await adminCreateUser({ azione: 'rinnova', id: u.id, ...date }, token());
    if (!ok || !data.success) throw new Error(data.error || 'Rinnovo fallito');
  };
  const scadenza = await rinnova({ titolo: `Rinnovare la tessera di ${u.nome} ${u.cognome}?`, prima: 'Dal ', salva });
  if (!scadenza) return;
  seMia(u.id, scadenza);
  caricaEmostra();
}

// La propria tessera: l'avviso di scadenza e i giorni che si possono prenotare cambiano subito, senza dover rientrare
function seMia(id, scadenza) {
  if (!state.loggedUser || String(state.loggedUser.id) !== String(id)) return;
  state.loggedUser.scadenza = scadenza;
  renderTesseratoExpiry();
  renderSlots();
}

// Chiede conferma e salva. Risponde con la nuova scadenza, se il rinnovo è riuscito
async function rinnova({ titolo, prima, salva }) {
  const { data_inizio, scadenza } = periodoRinnovo();
  const livello = await anteprimaLivello(data_inizio, scadenza, token());
  if (!await conferma({ titolo, testo: `${prima}${fmtData(data_inizio)} al ${fmtData(scadenza)}${livello ? `, livello ${livello}` : ''}.`, si: 'Rinnova' })) return;
  try {
    await salva({ data_inizio, scadenza });
    showToast('Tessera rinnovata fino al ' + fmtData(scadenza));
    return scadenza;
  } catch (err) {
    showToast(err instanceof TypeError ? 'Connessione assente. Riprova.' : err.message);
  }
}

// ---------- Eliminazione ----------
async function handleDelete(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  const label = u ? `${u.nome} ${u.cognome}` : id;
  if (!await conferma({ titolo: `Eliminare ${label}?`, testo: 'Non potrà più entrare nell\'app. Non si può annullare.', si: 'Elimina', pericolo: true })) return;
  try {
    const { ok, data } = await adminDeleteUser(id, TIPO, token());
    if (!ok || !data.success) throw new Error(data.error || 'Eliminazione fallita');
    showToast(label + ' eliminato');
    caricaEmostra();
    return true;
  } catch (err) {
    showToast(err.message);
  }
}

// ---------- Reset PIN (invariato) ----------
async function handleResetPin(userId) {
  const u = currentUsers.find(x => String(x.id) === String(userId));
  const label = u ? ((u.nome || '') + ' ' + (u.cognome || '')).trim() : userId;
  if (!await conferma({ titolo: 'Azzerare il PIN di ' + label + '?', testo: 'Al prossimo accesso ne sceglierà uno nuovo.', si: 'Azzera' })) return;
  try {
    const t = token();
    if (!t) throw new Error('sessione scaduta');
    const ok = await resetUserPin(TABELLA, userId, t);
    if (!ok) throw new Error('Reset fallito');
    showToast('PIN azzerato');
    caricaEmostra();
    return true;
  } catch (err) {
    console.error('Errore reset PIN:', err);
    showToast('Non riesco ad azzerare il PIN: ' + err.message);
  }
}
