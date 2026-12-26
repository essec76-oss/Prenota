// js/admin-users.js — Tesserati. L'admin: elenco, nuovo, prova, rinnova, segna pagato, modifica, elimina, reset PIN.
// Il direttivo: elenco senza codici né PIN, nuovo, prova, rinnova e segna pagato (lo decide api/create-user.js)
import { loadAdminUsers, resetUserPin, adminCreateUser, adminUpdateUser, adminDeleteUser, anteprimaLivello } from './api.js';
import { state } from './state.js';
import { LINK_APP } from './config.js';
import { showToast, escapeHtml, fmtData, piuGiorni, ico, copiaTesto } from './utils.js';
import { renderTesseratoExpiry } from './ui.js';
import { apriFinestra, closeModal, conferma } from './finestre.js';
import { leggiTelefono } from './richieste-contatto.js';
import { saluto, chatWhatsApp, tastiContatto, collegaCopia } from './contatti.js';
import { aChiSiPaga, campoPagamento, collegaPagamento, chiediIncasso, notaPagamenti } from './pagamenti.js';

// Esistono solo i tesserati: il livello (Light…Gold) si calcola da inizio e scadenza
const TABELLA = 'Tesserati';
const TIPO = 'tesserato';
const GIORNI_PROVA = 14; // il direttivo non può darne di più (lib/prove.js)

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
    const { tesserati, pagamenti, prove, incassano } = await loadAdminUsers(t, !admin());
    aChiSiPaga(incassano);
    currentUsers = tesserati.map(u => {
      const suoi = x => String(x.tesserato_id) === String(u.id);
      const pagati = pagamenti.filter(p => suoi(p) && p.pagato_il); // dal più recente
      const prova = prove.find(suoi);
      const inProva = !!prova && !pagati.length; // dal primo pagamento è un tesserato come gli altri
      return { ...u, daPagare: pagamenti.find(p => suoi(p) && !p.pagato_il), pagati, prova, inProva, livello: inProva ? 'Prova' : u.livello };
    });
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

// La tessera nuova non ancora pagata: spenta, ma non perché l'ha disattivata l'admin
const maiPagata = u => !!u.daPagare && u.daPagare.nuova;

const etichette = u => (u.inProva ? ' <span class="stato prova">Prova</span>' : '')
  + (u.daPagare ? ` <span class="stato da-pagare">${u.daPagare.nuova ? 'Da pagare' : u.inProva ? 'Tessera da pagare' : 'Rinnovo da pagare'}</span>` : '')
  + (u.attivo === false && !maiPagata(u) ? ' <span class="stato respinta">Non attivo</span>' : '')
  + (u.is_direttivo ? ' <span class="stato">Direttivo</span>' : '');

// «Segna pagato» a chi deve pagare, «Fai la tessera» a chi è in prova, «Rinnova» a chi non ha ancora la tessera fino alla nuova scadenza
function tastoTessera(u, classe) {
  const { anno, scadenza } = periodoRinnovo();
  const cosa = u.daPagare ? ['paga', 'Segna pagato'] : u.attivo === false || !u.scadenza ? null
    : u.inProva ? ['tessera', 'Fai la tessera'] : u.scadenza < scadenza ? ['rinnova', 'Rinnova ' + anno] : null;
  return cosa ? `<button class="${classe}" data-${cosa[0]}="${escapeHtml(String(u.id))}">${cosa[1]}</button>` : '';
}

function collegaTasti(container) {
  container.querySelectorAll('[data-paga]').forEach(b => b.addEventListener('click', () => handlePagato(b.dataset.paga)));
  container.querySelectorAll('[data-rinnova]').forEach(b => b.addEventListener('click', () => handleRinnovo(b.dataset.rinnova)));
  container.querySelectorAll('[data-tessera]').forEach(b => b.addEventListener('click', () => handleTessera(b.dataset.tessera)));
  container.querySelectorAll('.btn-altro').forEach(b => b.addEventListener('click', () => apriScheda(b.dataset.id)));
}

function renderUsersTable(container, users) {
  if (!users.length) {
    container.innerHTML = '<div class="user-list-empty">Ancora nessun tesserato.</div>';
    return;
  }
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
        ${tastoTessera(u, 'btn-renew-user')}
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

  collegaTasti(container);
  container.querySelectorAll('.btn-edit-user').forEach(b =>
    b.addEventListener('click', () => renderEditForm(b.dataset.id)));
  container.querySelectorAll('.btn-reset-pin').forEach(b =>
    b.addEventListener('click', () => handleResetPin(b.dataset.id)));
  container.querySelectorAll('.btn-delete-user').forEach(b =>
    b.addEventListener('click', () => handleDelete(b.dataset.id)));
}

// Quello che vede il direttivo: chi c'è, fino a quando, e il tasto per la tessera
function renderElenco(container, users) {
  const scaduta = u => u.scadenza && u.scadenza < oggiRoma();
  container.innerHTML = '<div class="lista-piena">' + users.map(u => `
    <div class="persona">
      <span class="riga-testo"><b>${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}${etichette(u)}</b>
        <small>${sportLabel(u)}${u.livello && !u.inProva ? ', livello ' + escapeHtml(u.livello) : ''}</small>
        <small${scaduta(u) ? ' class="u-scaduta"' : ''}>${u.scadenza ? (scaduta(u) ? 'Scaduta il ' : 'Scade il ') + fmtData(u.scadenza) : 'Non scade'}</small></span>
      ${tastoTessera(u, 'pillola')}
      <button class="btn-altro" data-id="${escapeHtml(String(u.id))}" aria-label="Telefono e dettagli di ${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}">${ico('altro')}</button>
    </div>`).join('') + '</div>';
  collegaTasti(container);
}

// La prova la allunga l'admin quando vuole; il direttivo una volta sola e prima che finisca (lib/prove.js)
const siAllunga = u => u.inProva && u.attivo !== false && !!u.scadenza && (admin() || (u.scadenza >= oggiRoma() && !u.prova.allungata_il));

// I tre puntini aprono la scheda del tesserato: come contattarlo, quando ha pagato e, per l'admin, tutto il resto
function apriScheda(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!u) return;
  const dati = [u.attivo === false && !maiPagata(u) && 'Account non attivo', u.is_direttivo && 'Direttivo', sportLabel(u), u.inProva ? 'in prova' : u.livello && 'livello ' + u.livello, u.data_inizio && 'dal ' + fmtData(u.data_inizio)].filter(Boolean).join(', ');
  const righe = (siAllunga(u) ? rigaScheda('allunga', 'rinnova', 'Allunga la prova', admin() ? 'Fino a quando vuoi tu' : 'Una volta sola, di due settimane al massimo') : '')
    + (admin() ? `
      ${u.daPagare && !u.daPagare.nuova ? rigaScheda('togli', 'x', ...(u.inProva ? ['Togli la tessera da pagare', 'Se è stata messa per sbaglio'] : ['Togli il rinnovo', 'Se è stato messo per sbaglio'])) : ''}
      ${!u.daPagare && u.pagati.length ? rigaScheda('annulla', 'x', 'Annulla il pagamento', 'Se è stato segnato per sbaglio') : ''}
      ${rigaScheda('modifica', 'modifica', 'Modifica', 'Nome, telefono, sport, tessera e permessi')}
      ${rigaScheda('pin', 'pin', 'Reset PIN', u.pin_set ? 'Ne sceglierà uno nuovo al prossimo accesso' : 'Non ha ancora scelto il PIN')}
      <button class="riga" data-fai="elimina" style="color:var(--pericolo);">${ico('cestino')}<span class="riga-testo"><b>Elimina</b></span></button>` : '');
  const foglio = apriFinestra(`
    <h2>${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}</h2>
    <p class="meta">${escapeHtml(dati)}.${admin() ? ' Codice ID: ' + escapeHtml(u.codice || '') : ''}<br>${escapeHtml(u.telefono || 'Senza telefono: ' + (admin() ? 'aggiungilo con «Modifica».' : 'lo aggiunge l\'admin.'))}</p>
    ${tastiContatto(u.telefono, saluto(u.nome || ''))}
    ${notaPagamenti(u, u.inProva && !admin() && !siAllunga(u) ? ' Altri giorni li può dare solo l\'admin.' : '')}
    ${righe ? '<div class="lista-piena">' + righe + '</div>' : ''}`, { annulla: openUserManagement });
  collegaCopia(foglio);
  const poiElenco = azione => async () => { if (await azione(id)) openUserManagement(); };
  const fai = {
    modifica: () => openUserManagement(() => renderEditForm(id)), pin: poiElenco(handleResetPin), elimina: poiElenco(handleDelete),
    annulla: poiElenco(handleAnnulla), togli: poiElenco(handleTogliRinnovo), allunga: poiElenco(handleAllunga)
  };
  foglio.querySelectorAll('[data-fai]').forEach(b => b.addEventListener('click', fai[b.dataset.fai]));
}

const rigaScheda = (fai, icona, titolo, testo) =>
  `<button class="riga" data-fai="${fai}">${ico(icona)}<span class="riga-testo"><b>${titolo}</b><small>${testo}</small></span></button>`;

// ---------- Form condiviso (creazione e modifica) ----------
function opt(val, label, sel) {
  return `<option value="${val}" ${sel === val ? 'selected' : ''}>${label}</option>`;
}

function interruttore(id, titolo, testo, acceso, fermo) {
  return `<label class="riga" for="${id}"><span class="riga-testo"><b>${titolo}</b><small>${testo}</small></span>
    <input type="checkbox" role="switch" class="interruttore" id="${id}"${acceso ? ' checked' : ''}${fermo ? ' disabled' : ''}></label>`;
}

// Un permesso che il database non ha detto non si mostra, così salvando non si cambia per sbaglio.
// Chi è in prova non sta nel direttivo: l'interruttore resta al suo posto, ma spento e fermo
function campiPermessi(v) {
  const righe = (typeof v.is_direttivo === 'boolean' ? interruttore('f-direttivo', 'Direttivo', v.inProva ? 'Chi è in prova non può farne parte'
      : 'Lavora le richieste, crea e rinnova le tessere, può prenotare i tornei', v.is_direttivo && !v.inProva, v.inProva) : '')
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
    ${campiDate(v)}
    ${v.isEdit ? '' : campoPagamento(true)}${campiPermessi(v)}
    <div class="form-error" id="f-error" role="alert"></div>`;
}

const campiDate = v => `
    <div class="name-field"><label for="f-inizio">Inizio tessera</label>
      <input id="f-inizio" type="date" value="${escapeHtml(v.data_inizio || '')}"></div>
    <div class="name-field"><label for="f-scadenza">Scadenza${v.isEdit ? ' (lasciala vuota se non scade)' : ''}</label>
      <input id="f-scadenza" type="date" value="${escapeHtml(v.scadenza || '')}"></div>
    <div class="anteprima-livello" id="f-livello"></div>`;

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

// Anteprima del livello mentre si scelgono le date (calcolo fatto dal server). Una prova non ha livello: si dice quanto dura.
// quando: riceve il livello a ogni cambio, vuoto se non c'è o non si sa
function collegaAnteprimaLivello(inProva = () => false, quando = () => {}) {
  const el = document.getElementById('f-livello');
  const inizio = document.getElementById('f-inizio');
  const scad = document.getElementById('f-scadenza');
  if (!el || !inizio || !scad) return;
  const mostra = (testo, livello) => { el.innerHTML = testo; quando(livello || ''); };
  const aggiorna = async () => {
    const i = inizio.value, s = scad.value;
    if (!i || !s) return mostra('');
    if (s < i) return mostra('La scadenza è prima dell\'inizio.');
    if (inProva()) {
      const giorni = Math.round((Date.parse(s) - Date.parse(i)) / 864e5);
      return mostra('Tessera di <strong>prova</strong>: ' + giorni + (giorni === 1 ? ' giorno.' : ' giorni.'));
    }
    const l = await anteprimaLivello(i, s, token());
    if (i !== inizio.value || s !== scad.value || inProva()) return; // intanto ha scelto altro
    mostra(l ? 'Con queste date il livello è <strong>' + escapeHtml(l) + '</strong>.' : '', l);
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
  // Il permesso Direttivo lo dà solo l'admin, e a una tessera nuova solo se è Gold. Agli altri lo può dare dopo, da Modifica
  container.innerHTML = `
    ${campiForm({ ...datiNuovo(), is_direttivo: admin() ? false : undefined })}${tastiNuovo}`;

  const pagatoA = pagamentoNuovo(container);
  const direttivo = document.getElementById('f-direttivo');
  const soloGold = livello => { if (direttivo) direttivo.closest('.permessi').hidden = direttivo.disabled = livello !== 'Gold'; };
  soloGold('');
  collegaAnteprimaLivello(() => pagatoA() === 'prova', soloGold);
  document.getElementById('f-annulla').addEventListener('click', () => switchTab('tesserato'));
  document.getElementById('f-salva').addEventListener('click', async () => { if (await salvaCreazione(manda, pagatoA)) switchTab(TIPO); });
}

// Con «Prova» le date diventano due settimane da oggi, e si possono cambiare. Ripensandoci tornano quelle di prima
function pagamentoNuovo(dove) {
  const [inizio, scadenza] = ['#f-inizio', '#f-scadenza'].map(campo => dove.querySelector(campo));
  let prima = null;
  return collegaPagamento(dove, {
    daPagare: 'Non può entrare finché non segni il pagamento.', pagato: 'Può entrare subito.',
    prova: 'Può entrare subito e gioca gratis fino alla scadenza scritta qui sopra' + (admin() ? '' : ', al massimo due settimane') + '. Per continuare dovrà fare la tessera.'
  }, scelta => {
    const date = scelta === 'prova' ? !prima && [oggiRoma(), piuGiorni(oggiRoma(), GIORNI_PROVA)] : prima;
    if (!date) return;
    prima = scelta === 'prova' ? [inizio.value, scadenza.value] : null;
    [inizio.value, scadenza.value] = date;
    scadenza.dispatchEvent(new Event('change')); // aggiorna la riga del livello
  });
}

// Tessere nuove, rinnovi e pagamenti, per admin e direttivo (api/create-user.js)
async function manda(corpo) {
  const { ok, data } = await adminCreateUser(corpo, token());
  if (!ok || !data.success) throw new Error(data.error || 'Non sono riuscito a salvare. Riprova.');
  return data;
}

// Risponde true se il tesserato è stato creato. crea: la chiamata al server, che risponde con codice e livello.
// pagatoA: legge la scelta del pagamento
async function salvaCreazione(crea, pagatoA) {
  const scelta = pagatoA(), prova = scelta === 'prova';
  const v = { ...leggiCampi(TIPO), ...(prova ? { prova } : { pagato_a: scelta }) };
  if (!v.nome || !v.cognome || !v.telefono) return mostraErrore('Nome, cognome e telefono sono obbligatori.');
  const { errore } = leggiTelefono(v.telefono);
  if (errore) return mostraErrore(errore);
  if (!v.data_inizio || !v.scadenza) return mostraErrore('Inizio e scadenza della tessera sono obbligatori.');
  if (v.scadenza < v.data_inizio) return mostraErrore('La scadenza non può essere prima dell\'inizio.');
  const btn = document.getElementById('f-salva');
  btn.disabled = true; // un doppio tocco creerebbe due tessere
  try {
    const { codice, livello } = await crea(v);
    const entra = scelta !== null; // pagata o in prova: può entrare subito
    const messaggio = 'Ciao ' + v.nome + (prova ? ', la tua prova al Tennis Club Nulvi è pronta: giochi gratis fino al ' + fmtData(v.scadenza)
      : ', la tua tessera del Tennis Club Nulvi è pronta') + (entra ? '.\nApri ' : ': manca solo il pagamento.\nAppena è registrato, apri ')
      + LINK_APP + ' ed entra con questo codice: ' + codice + '\nAl primo accesso scegli un PIN di 6 cifre.';
    const chat = chatWhatsApp(v.telefono, messaggio);
    const copia = await conferma({
      titolo: v.nome + ' ' + v.cognome + (prova ? ' è in prova' : entra ? ' è tesserato' : ' deve ancora pagare'),
      testo: (prova ? 'Fino al ' + fmtData(v.scadenza) + '. ' : livello ? 'Livello ' + livello + '. ' : '') + 'Questo è il codice per entrare: ' + (entra ? 'mandaglielo, al primo accesso sceglierà il PIN.'
        : 'puoi già mandarglielo, ma funzionerà solo quando segni il pagamento.')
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
// chiama: le azioni di api/richieste.js su quella richiesta. incassano: a chi si può pagare.
// I permessi non si danno da qui, quindi non si mostrano
export function tesseraDa(richiesta, chiama, incassano) {
  aChiSiPaga(incassano);
  return new Promise(fine => {
    const chiudi = () => { closeModal(); fine(); };
    const foglio = apriFinestra(`
      <h2>Nuova tessera</h2>
      <p class="meta">I dati arrivano dalla richiesta: controllali prima di creare.</p>
      ${campiForm({ ...datiNuovo(), nome: String(richiesta.nome || '').trim(), cognome: String(richiesta.cognome || '').trim(), telefono: richiesta.telefono, sport: richiesta.sport })}${tastiNuovo}
    `, { annulla: chiudi });
    const pagatoA = pagamentoNuovo(foglio);
    collegaAnteprimaLivello(() => pagatoA() === 'prova');
    document.getElementById('f-annulla').addEventListener('click', chiudi);
    document.getElementById('f-salva').addEventListener('click', async () => {
      if (await salvaCreazione(v => chiama('tessera', v), pagatoA)) chiudi();
    });
  });
}

// Chi ha scritto è già tesserato: si segna il pagamento che manca oppure si propone il rinnovo, o la tessera a chi è in prova.
// Risponde se è stato fatto
export async function rinnovoDa(u, chiama, incassano) {
  aChiSiPaga(incassano);
  const nome = u.nome + ' ' + u.cognome;
  const info = (titolo, testo) => conferma({ titolo, testo, si: 'Ho capito', no: '' }).then(() => null);
  if (u.da_pagare && (u.da_pagare.nuova || u.attivo !== false)) return segnaPagato({ ...u, daPagare: u.da_pagare, inProva: u.in_prova }, pagato_a => chiama('pagato', { pagato_a }));
  if (u.attivo === false) return info(nome + ' è già tesserato, ma non attivo', state.loggedUser.is_admin
    ? 'Per farlo rientrare apri Gestione, Tesserati, Modifica e riaccendi «Account attivo».' : 'Per farlo rientrare serve l\'admin.');
  if (u.in_prova && u.scadenza) return faiTessera(u, dati => chiama('rinnova', dati));
  if (!u.scadenza || u.scadenza >= periodoRinnovo().scadenza) {
    return info(nome + ' è già tesserato', u.scadenza ? 'La tessera è valida fino al ' + fmtData(u.scadenza) + '.' : 'La sua tessera non scade.');
  }
  return rinnova(u, {
    titolo: nome + ' è già tesserato',
    prima: 'La tessera ' + (u.scadenza < oggiRoma() ? 'è scaduta il ' : 'scade il ') + fmtData(u.scadenza) + '. Rinnovo: dal ',
    salva: dati => chiama('rinnova', dati)
  });
}

// ---------- Modifica ----------
function renderEditForm(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!u) return showToast('Utente non trovato');
  const container = document.getElementById('admin-users-container');
  container.innerHTML = `
    <h3>Modifica ${escapeHtml((u.nome || '') + ' ' + (u.cognome || ''))}</h3>
    ${maiPagata(u) ? '<p class="meta">L\'accesso è chiuso: si apre quando segni il pagamento.</p>' : ''}
    ${campiForm({
      tipo: currentTipo, isEdit: true,
      nome: u.nome, cognome: u.cognome, telefono: u.telefono, sport: sportValue(u),
      data_inizio: u.data_inizio, scadenza: u.scadenza,
      is_direttivo: u.is_direttivo, inProva: u.inProva, attivo: maiPagata(u) ? undefined : u.attivo, is_admin: u.is_admin
    })}
    <div class="modal-actions">
      <button class="btn-cancel" id="f-annulla">Annulla</button>
      <button class="btn-confirm" id="f-salva">Salva</button>
    </div>`;
  collegaAnteprimaLivello(() => u.inProva);
  document.getElementById('f-annulla').addEventListener('click', () => switchTab('tesserato'));
  document.getElementById('f-salva').addEventListener('click', () => salvaModifica(u));
}

async function salvaModifica({ id, inProva }) {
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
      is_direttivo: inProva ? false : v.is_direttivo, attivo: v.attivo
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
  const salva = dati => manda({ azione: 'rinnova', id: u.id, ...dati });
  if (await rinnova(u, { titolo: `Rinnovare la tessera di ${u.nome} ${u.cognome}?`, prima: 'Dal ', salva })) caricaEmostra();
}

// La propria tessera: l'avviso di scadenza e i giorni che si possono prenotare cambiano senza dover rientrare
function seMia(id, scadenza) {
  if (!state.loggedUser || String(state.loggedUser.id) !== String(id)) return;
  state.loggedUser.scadenza = scadenza;
  renderTesseratoExpiry();
}

// Chiede conferma e se è pagato, poi salva. Risponde true se il rinnovo è riuscito
async function rinnova(u, { titolo, prima, salva }) {
  const { data_inizio, scadenza } = periodoRinnovo();
  const livello = await anteprimaLivello(data_inizio, scadenza, token());
  const risposta = conferma({ titolo, testo: `${prima}${fmtData(data_inizio)} al ${fmtData(scadenza)}${livello ? `, livello ${livello}` : ''}.`, extra: campoPagamento(), si: 'Rinnova' });
  const pagatoA = collegaPagamento(document.querySelector('.domanda'), {
    daPagare: 'Il rinnovo vale solo quando segni il pagamento: intanto la tessera ' + (u.scadenza < oggiRoma() ? 'resta scaduta.' : 'scade ancora il ' + fmtData(u.scadenza) + '.'),
    pagato: 'Il rinnovo vale subito.'
  });
  if (!await risposta) return;
  const pagato_a = pagatoA();
  return salvaTessera(async () => {
    await salva({ data_inizio, scadenza, pagato_a });
    if (pagato_a !== null) seMia(u.id, scadenza);
    return pagato_a === null ? 'Rinnovo da pagare: segnalo quando paga' : 'Tessera rinnovata fino al ' + fmtData(scadenza);
  });
}

// ---------- Dalla prova alla tessera ----------
async function handleTessera(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (u && await faiTessera(u, dati => manda({ azione: 'rinnova', id: u.id, ...dati }))) caricaEmostra();
}

// Resta la stessa persona. Le date si scelgono, perché c'è chi dopo la prova fa solo un mese. Risponde true se è stata fatta
async function faiTessera(u, salva) {
  const finita = u.scadenza < oggiRoma(), date = periodoRinnovo();
  const risposta = conferma({
    titolo: `Tessera per ${u.nome} ${u.cognome}`,
    testo: `La prova ${finita ? 'è finita' : 'finisce'} il ${fmtData(u.scadenza)}. Codice, PIN e prenotazioni restano i suoi.`,
    extra: campiDate(date) + campoPagamento(), si: 'Fai la tessera'
  });
  const domanda = document.querySelector('.domanda');
  const leggi = (campo, altrimenti) => domanda ? domanda.querySelector(campo).value : altrimenti;
  const pagatoA = collegaPagamento(domanda, {
    daPagare: 'La tessera vale solo quando segni il pagamento: ' + (finita ? 'intanto resta fuori.' : 'intanto continua la prova.'), pagato: 'La tessera vale subito.'
  });
  collegaAnteprimaLivello();
  if (!await risposta) return;
  return salvaTessera(async () => {
    const data_inizio = leggi('#f-inizio', date.data_inizio), scadenza = leggi('#f-scadenza', date.scadenza), pagato_a = pagatoA();
    if (!data_inizio || !scadenza) throw new Error('Servono l\'inizio e la scadenza della tessera.');
    if (scadenza < data_inizio) throw new Error('La scadenza non può essere prima dell\'inizio.');
    if (scadenza <= u.scadenza) throw new Error('La tessera deve durare più della prova, che ' + (finita ? 'è finita' : 'finisce') + ' il ' + fmtData(u.scadenza) + '.');
    await salva({ data_inizio, scadenza, pagato_a });
    return pagato_a === null ? 'Tessera da pagare: segnala quando paga' : 'Tessera fatta fino al ' + fmtData(scadenza);
  });
}

// ---------- Allungare la prova ----------
async function handleAllunga(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  const finita = u.scadenza < oggiRoma(), da = finita ? oggiRoma() : u.scadenza;
  const massimo = admin() ? '' : piuGiorni(u.scadenza, GIORNI_PROVA);
  const risposta = conferma({
    titolo: `Allungare la prova di ${u.nome} ${u.cognome}?`,
    testo: (finita ? 'È finita il ' : 'Adesso finisce il ') + fmtData(u.scadenza) + '.' + (massimo ? ' Puoi farlo una volta sola, al massimo fino al ' + fmtData(massimo) + '.' : ''),
    extra: `<div class="name-field"><label for="f-fino">Nuova scadenza</label>
      <input id="f-fino" type="date" value="${piuGiorni(da, 7)}" min="${piuGiorni(da, 1)}"${massimo ? ` max="${massimo}"` : ''}></div>`,
    si: 'Allunga'
  });
  const campo = document.querySelector('.domanda #f-fino');
  if (!await risposta) return;
  return salvaTessera(async () => {
    const scadenza = campo ? campo.value : piuGiorni(da, 7);
    if (!scadenza) throw new Error('Scegli la nuova scadenza.');
    await manda({ azione: 'allunga', id: u.id, scadenza });
    return 'Prova allungata fino al ' + fmtData(scadenza);
  });
}

// fai: salva e risponde con il messaggio da mostrare. Se non riesce mostra il motivo
async function salvaTessera(fai) {
  try {
    showToast(await fai());
    return true;
  } catch (err) {
    showToast(err instanceof TypeError ? 'Connessione assente. Riprova.' : err.message);
  }
}

// ---------- Pagamento ----------
// u.daPagare: la tessera nuova o il rinnovo da pagare. salva: la chiamata al server, con chi ha preso i soldi
async function segnaPagato(u, salva) {
  const { nuova, scadenza } = u.daPagare;
  const pagato_a = await chiediIncasso(`${u.nome} ${u.cognome} ha pagato?`, nuova ? 'L\'accesso si apre subito.'
    : (u.inProva ? 'La tessera' : 'Il rinnovo') + ' fino al ' + fmtData(scadenza) + ' vale subito.');
  if (!pagato_a) return;
  return salvaTessera(async () => {
    await salva(pagato_a);
    if (!nuova) seMia(u.id, scadenza);
    return 'Pagamento segnato';
  });
}

async function handlePagato(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (u && await segnaPagato(u, pagato_a => manda({ azione: 'pagato', id: u.id, pagato_a }))) caricaEmostra();
}

// I due rimedi agli sbagli, solo per l'admin
async function handleAnnulla(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  const [p] = u.pagati;
  if (!await conferma({
    titolo: `Annullare il pagamento di ${u.nome} ${u.cognome}?`,
    testo: p.nuova ? 'Torna «da pagare» e non entra più finché non lo segni di nuovo.'
      : u.prova && u.pagati.length === 1 ? 'La tessera torna «da pagare» e resta la prova, ' + (p.prima_scadenza < oggiRoma() ? 'finita il ' : 'fino al ') + fmtData(p.prima_scadenza) + '.' + (u.is_direttivo ? ' Esce anche dal direttivo.' : '')
      : 'Il rinnovo torna «da pagare» e la tessera torna a scadere il ' + fmtData(p.prima_scadenza) + '.',
    si: 'Sì, annulla', no: 'Lascia così', pericolo: true
  })) return;
  return salvaTessera(async () => {
    await manda({ azione: 'annulla-pagamento', id: p.id });
    if (!p.nuova) seMia(u.id, p.prima_scadenza);
    return 'Pagamento annullato';
  });
}

async function handleTogliRinnovo(id) {
  const u = currentUsers.find(x => String(x.id) === String(id));
  if (!await conferma({
    titolo: `Togliere ${u.inProva ? 'la tessera da pagare' : 'il rinnovo'} di ${u.nome} ${u.cognome}?`,
    testo: (u.inProva ? 'La prova' : 'La tessera') + ' resta com\'è: ' + (u.scadenza < oggiRoma() ? 'è scaduta il ' : 'scade il ') + fmtData(u.scadenza) + '.', si: 'Togli', pericolo: true
  })) return;
  return salvaTessera(async () => {
    await manda({ azione: 'togli-rinnovo', id: u.daPagare.id });
    return u.inProva ? 'Tessera tolta' : 'Rinnovo tolto';
  });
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
