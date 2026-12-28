// ============================================================
// auth.js — Login, logout, ensureAuthUser, 2FA, admin toggle
// ============================================================

import { state } from './state.js';
import { dateKey, showToast, escapeHtml, setLoginPinVisible } from './utils.js';
import { apriFinestra, closeModal, conferma, suChiusura } from './finestre.js';
import { appLogin, verify2FA, setup2FA, verify2FASetup, disable2FA, getTotpStatus, loadMioLivello, loadRichieste } from './api.js';
import { showLoggedInUI, showAuthUI, renderTesseratoExpiry, renderUserBadge } from './ui.js';
import { updateBookingDots } from './calendar.js';
import { renderSlots } from './slots.js';
import { mostraSceltaPin } from './pin.js';
import { vaiA } from './viste.js';

// ---------- MODULO DI ACCESSO ----------
// Chi è già entrato da questo telefono trova il suo nome e mette solo il PIN
export function prefillLastCodice() {
  let codice = '', conPin = false, nome = '';
  try {
    codice = localStorage.getItem('lastLoginCodice') || '';
    conPin = localStorage.getItem('lastLoginConPin') === '1';
    nome = localStorage.getItem('lastLoginNome') || '';
  } catch (e) {}
  document.getElementById('login-codice').value = codice;
  setLoginPinVisible(!!(codice && conPin));
  testoAccesso(codice && conPin ? nome : '');
}

function testoAccesso(nome) {
  document.getElementById('codice-field').hidden = !!nome;
  document.getElementById('accesso-titolo').textContent = nome ? 'Ciao ' + nome : 'Entra con la tua tessera';
  document.getElementById('accesso-testo').textContent = nome ? 'Metti il PIN per entrare.' : 'Usa il codice che hai ricevuto al tesseramento.';
  const cambia = document.getElementById('cambia-codice');
  cambia.hidden = !nome;
  cambia.textContent = 'Non sei ' + nome + '? Usa un altro codice';
}

export function cambiaCodice() {
  testoAccesso('');
  setLoginPinVisible(false);
  document.getElementById('login-error').textContent = '';
  const el = document.getElementById('login-codice');
  el.value = '';
  el.focus();
}

// Ricorda codice e nome (non il PIN) per il prossimo accesso
function ricordaAccesso(utente) {
  try {
    localStorage.setItem('lastLoginCodice', utente.codice);
    localStorage.setItem('lastLoginConPin', utente.pin_set ? '1' : '');
    localStorage.setItem('lastLoginNome', utente.nome || '');
  } catch (e) {}
}

// Accesso dentro una finestra: è lo stesso modulo del Profilo, che a finestra chiusa torna al suo posto.
// dopo: cosa stava facendo chi è entrato (per esempio prenotare quell'orario); perche: motivo da scrivere sotto il titolo
let dopoAccesso = null;
export function apriAccesso(dopo, perche) {
  const modulo = document.getElementById('accesso');
  const casa = modulo.parentNode, segue = modulo.nextSibling;
  const foglio = apriFinestra('<div></div>');
  foglio.firstElementChild.replaceWith(modulo);
  foglio.setAttribute('aria-labelledby', 'accesso-titolo');
  dopoAccesso = dopo || null;
  const testo = document.getElementById('accesso-testo');
  if (perche) testo.prepend(perche + ' ');
  suChiusura(() => {
    modulo.replaceWith(modulo.cloneNode(true)); // resta visibile mentre la finestra scivola via
    casa.insertBefore(modulo, segue);
    if (perche) testo.textContent = testo.textContent.replace(perche + ' ', '');
    document.getElementById('login-error').textContent = '';
    dopoAccesso = null;
  });
  const pin = document.getElementById('login-pin');
  (document.getElementById('pin-field').style.display === 'none' ? document.getElementById('login-codice') : pin).focus({ preventScroll: true });
}

// Mezzo minuto prima della scadenza vera, così nessuna richiesta parte con una sessione già finita
function fineSessione(session) {
  return Date.now() + (((session && session.expires_in) || 3600) - 30) * 1000;
}

export function sessioneFinita() {
  if (!state.loggedUser) return;
  closeModal();
  handleLogout();
  showToast('Sessione scaduta: rientra con il tuo PIN.');
}

// Quando si torna sulla pagina (telefono riaperto, scheda ripresa): dati freschi, niente sessioni morte
export function alRientro() {
  if (dateKey(new Date()) !== dateKey(state.today)) { window.location.reload(); return; }
  if (state.loggedUser && Date.now() > state.loggedUser.sessioneFino) { sessioneFinita(); return; }
  updateBookingDots();
  renderSlots();
  if (state.vista === 'partite') import('./partite.js').then(m => m.renderPartite());
  if (state.loggedUser) mostraCancellate();
}

// Le partite che gli altri hanno cancellato, a tutta pagina: appena si entra e ogni volta che si torna sull'app
const mostraCancellate = () => import('./cancellate.js').then(m => m.mostraCancellate());

// ---------- LOGIN ----------
export async function handleLogin() {
  const codice = document.getElementById('login-codice').value.trim().toLowerCase();
  const pinEl = document.getElementById('login-pin');
  const pin = pinEl ? pinEl.value.trim() : '';
  const errorEl = document.getElementById('login-error');
  const loginBtn = document.getElementById('login-btn');

  if (!codice) {
    errorEl.textContent = 'Scrivi il tuo codice ID.';
    return;
  }
  const isTesseratoCode = /^t[a-z0-9\-]{4,20}$/.test(codice);
  if (!isTesseratoCode) {
    errorEl.textContent = 'Codice non valido. Controlla il codice ricevuto al tesseramento.';
    return;
  }

  if (pin && !/^\d{6}$/.test(pin)) {
    errorEl.textContent = 'Il PIN ha 6 cifre.';
    return;
  }

  errorEl.textContent = '';
  loginBtn.disabled = true;
  loginBtn.textContent = 'Controllo…';

  try {
    const tipo = 'tesserato'; // esistono solo i tesserati
    console.log('🔍 Cerco utente con codice [REDACTED]');

    const res = await appLogin(codice, pin);

    // ============ ORDINE CONTROLLI IMPORTANTE ============
    // 1. Rate limit (429) — priorità massima
    if (res.status === 429) {
      errorEl.textContent = 'Troppi tentativi. Riprova tra qualche minuto.';
      loginBtn.disabled = false;
      return;
    }

    // 2. 401: PIN richiesto o PIN sbagliato (DEVE venire PRIMA di !res.ok)
    if (res.status === 401) {
      const errResp = await res.json().catch(() => ({}));

      if (errResp.pin_required) {
        setLoginPinVisible(true);
        const pinInput = document.getElementById('login-pin');
        if (pinInput) pinInput.focus();
        loginBtn.disabled = false;
        return;
      }

      if (errResp.error === 'PIN non corretto') {
        errorEl.textContent = 'PIN sbagliato. Riprova.';
        const pinInput = document.getElementById('login-pin');
        setLoginPinVisible(true);
        if (pinInput) pinInput.focus();
        loginBtn.disabled = false;
        return;
      }

      errorEl.textContent = errResp.error || 'Accesso negato.';
      loginBtn.disabled = false;
      return;
    }

    // 3. Ora è sicuro controllare !res.ok (401 e 429 già gestiti sopra)
    if (!res.ok) throw new Error('Errore di connessione');
    // ======================================================

    const loginResp = await res.json();
    const data = loginResp.utente ? [loginResp.utente] : [];
    console.log('📦 Dati ricevuti (struttura utente):', data.map(u => ({ id: u.id, nome: u.nome, tipo: u.tipo })));

    if (data.length === 0) {
      errorEl.textContent = 'Codice non valido. Controlla di averlo scritto bene.';
      loginBtn.disabled = false;
      return;
    }

    const utente = data[0];

    // Tesserato scaduto/disattivato: niente accesso, form di contatto col direttivo
    const oggiLogin = dateKey(new Date());
    const scadutoLogin = utente.scadenza && utente.scadenza < oggiLogin;
    const inattivoLogin = utente.attivo === false;
    if (scadutoLogin || inattivoLogin) {
      errorEl.textContent = '';
      loginBtn.disabled = false;
      const { mostraFormRichiestaContatto } = await import('./richieste-contatto.js');
      closeModal();
      mostraFormRichiestaContatto({
        nome: utente.nome,
        cognome: utente.cognome,
        sport: utente.is_tennis_member && utente.is_padel_member ? 'both'
             : utente.is_tennis_member ? 'tennis'
             : utente.is_padel_member ? 'padel' : 'both',
        tipo: tipo,
        scadenza: utente.scadenza || null,
        inattivo: inattivoLogin,
        da_pagare: utente.da_pagare === true, // questo e la prova li dice app-login a chi resta fuori
        prova: utente.prova === true,
        codice: ''
      });
      return;
    }

    await completeLogin(utente, tipo, pin, loginResp.session);
  } catch (e) {
    errorEl.textContent = 'Connessione assente. Riprova.';
    loginBtn.disabled = false;
    console.error('❌ Errore:', e);
  } finally {
    loginBtn.textContent = 'Entra';
  }
}

// poi: cosa stava facendo prima di entrare
export async function completeLogin(utente, tipo, pin, sessionFromAppLogin, poi = dopoAccesso) {
  let accessToken = null;

  if (sessionFromAppLogin && sessionFromAppLogin.access_token) {
    accessToken = sessionFromAppLogin.access_token;
    console.log('🔐 Sessione ottenuta da app-login');
  } else {
    // Le password Supabase Auth sono casuali: la sessione arriva solo da app-login
    console.warn('⚠️ Nessuna sessione disponibile da app-login');
  }

  state.loggedUser = {
    id: utente.id,
    nome: utente.nome,
    cognome: utente.cognome,
    codice: utente.codice,
    tipo: tipo,
    is_tennis_member: utente.is_tennis_member || false,
    is_padel_member: utente.is_padel_member || false,
    is_admin: utente.is_admin || false,
    is_direttivo: utente.is_direttivo || false,
    scadenza: utente.scadenza || null,
    totp_enabled: utente.totp_enabled || false,
    pin_set: utente.pin_set === true,
    authenticated: !!accessToken,
    accessToken: accessToken,
    sessioneFino: fineSessione(sessionFromAppLogin)
  };

  console.log('✅ Utente loggato:', state.loggedUser.nome, state.loggedUser.cognome);
  document.getElementById('login-error').textContent = '';
  document.getElementById('login-btn').disabled = false;
  ricordaAccesso(state.loggedUser);

  closeModal();

  // Primo accesso: prima si sceglie il PIN. Salvandolo il server chiude la sessione: si rientra da soli con quello
  if (!state.loggedUser.pin_set) {
    mostraSceltaPin(true, (ok, nuovo) => { if (ok) rientra(utente.codice, nuovo, poi); });
    return;
  }

  showLoggedInUI();
  renderUserBadge();
  caricaLivello();
  setupAdminToggle();
  renderTesseratoExpiry();
  renderSlots();
  mostraCancellate();

  if (poi) poi(); else showToast('Ciao ' + state.loggedUser.nome);
}

async function rientra(codice, pin, poi) {
  showToast('PIN salvato, ti faccio entrare…');
  const r = await appLogin(codice, pin).then(res => res.json()).catch(() => ({}));
  if (r.utente && r.session) return completeLogin(r.utente, r.tipo, pin, r.session, poi);
  handleLogout();
  showToast('PIN salvato. Adesso entra con quello.');
}

// ---------- LOGOUT ----------
export function handleLogout() {
  state.loggedUser = null;
  state.adminMode = false;
  state.partite = 'mie';
  showAuthUI();
  prefillLastCodice();
  document.getElementById('login-error').textContent = '';
  setupAdminToggle();
  renderTesseratoExpiry();
  renderSlots();
  document.getElementById('partite-elenco').innerHTML = '';
  document.querySelectorAll('.cancellate').forEach(d => d.remove());
  if (state.vista === 'partite') import('./partite.js').then(m => m.renderPartite());
}

// ---------- GESTIONE (admin e direttivo) ----------
export function setupAdminToggle() {
  const u = state.loggedUser;
  const admin = !!u && u.is_admin === true;
  const vedeRichieste = admin || (!!u && u.is_direttivo === true);
  const el = id => document.getElementById(id);

  el('voce-gestione').hidden = !vedeRichieste;
  if (!vedeRichieste && state.vista === 'gestione') vaiA('prenota');
  ['admin-toggle-container', 'admin-keybox-btn', 'admin-2fa-btn'].forEach(id => { el(id).hidden = !admin; });
  el('admin-toggle').checked = state.adminMode = false;
  contaRichieste(0);
  segnalaModuloChiuso(null);
  el('avvisi-spenti').hidden = true;
  if (!vedeRichieste) return;

  mostraStato2FA();
  el('admin-toggle').onchange = function () {
    if (this.checked) { this.checked = false; attivaAdmin(); return; }
    state.adminMode = false;
    showToast('Modalità amministratore spenta');
    renderSlots();
  };
  // Il direttivo vede l'elenco, crea e rinnova; l'admin può tutto, ma dopo la verifica
  const tesserati = () => import('./admin-users.js').then(m => m.openUserManagement());
  el('admin-users-btn').onclick = admin ? () => conAdmin(tesserati) : tesserati;
  el('admin-users-btn').querySelector('small').textContent = 'Nuovi, rinnovi' + (admin ? ', pagamenti e PIN' : ' e pagamenti');
  el('admin-keybox-btn').onclick = () => conAdmin(() => import('./admin-keybox.js').then(m => m.openKeyboxManagement()));
  el('admin-2fa-btn').onclick = () => conAdmin(open2FAManagement);
  // Le richieste si vedono anche senza modalità admin / verifica 2FA
  el('admin-richieste-btn').onclick = () => import('./admin-richieste.js').then(m => m.openRichiestePanel());
  loadRichieste('nuova', u.accessToken)
    .then(({ ok, data }) => {
      if (!ok || state.loggedUser !== u) return;
      contaRichieste((data.richieste || []).length);
      segnalaModuloChiuso(data.chiuso_fino);
    })
    .catch(() => {});
  import('./notifiche.js').then(m => m.preparaAvvisi()).catch(() => {});
}

// Chi tocca un avviso arriva qui: se non è entrato, prima mette il PIN
export function apriRichieste() {
  if (state.loggedUser && Date.now() > state.loggedUser.sessioneFino) sessioneFinita();
  const apri = () => import('./admin-richieste.js').then(m => m.openRichiestePanel());
  if (state.loggedUser) apri(); else apriAccesso(apri, 'Stai aprendo le richieste.');
}

// Pallino rosso con le richieste ancora da lavorare
export function contaRichieste(n) {
  const voce = document.getElementById('voce-gestione');
  let pallino = voce.querySelector('.conta');
  if (!pallino) {
    pallino = document.createElement('b');
    pallino.className = 'conta';
    voce.appendChild(pallino);
  }
  [pallino, document.getElementById('conta-richieste')].forEach(e => { e.hidden = !n; e.textContent = n; });
}

// Avviso in Gestione se il modulo pubblico si è chiuso per troppe richieste
export function segnalaModuloChiuso(fino) {
  document.getElementById('richieste-chiuso').hidden = !fino;
}

function mostraStato2FA() {
  document.getElementById('admin-2fa-status').textContent = state.loggedUser.totp_enabled
    ? 'Protetta dalla verifica in due passaggi' : 'Senza verifica in due passaggi: conviene attivarla';
}

// Se la modalità amministratore è spenta la accende da sola, poi apre quello che si è toccato
function conAdmin(apri) { if (state.adminMode) apri(); else attivaAdmin(apri); }

function attivaAdmin(poi) {
  const accendi = () => {
    if (!state.loggedUser.accessToken) { showToast('Sessione non disponibile. Esci e rientra con il PIN.'); return; }
    state.adminMode = true;
    document.getElementById('admin-toggle').checked = true;
    renderSlots();
    if (poi) poi(); else showToast('Modalità amministratore accesa');
  };
  if (state.loggedUser.totp_enabled) openAdmin2FAVerification(accendi); else accendi();
}

// Da una scheda aperta, per esempio una richiesta: il codice si chiede lì sopra, senza chiuderla.
// Al direttivo non serve. Risponde true se si può andare avanti; se la verifica riesce accende la modalità amministratore
export async function verificaSopra(perche) {
  const u = state.loggedUser;
  if (state.adminMode || !u.is_admin || !u.totp_enabled) return true;
  let errore = '';
  while (true) {
    const risposta = conferma({
      titolo: 'Verifica amministratore', testo: perche, si: 'Verifica',
      extra: `<div class="name-field"><label for="sopra-codice">Codice di 6 cifre di Proton</label>
        <input id="sopra-codice" class="codice-campo" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>
        <div class="form-error" role="alert">${escapeHtml(errore)}</div>`
    });
    const domanda = document.querySelector('.domanda'), campo = document.getElementById('sopra-codice');
    if (campo) {
      campo.focus();
      campo.addEventListener('input', () => { if (/^\d{6}$/.test(campo.value.trim())) domanda.close('si'); });
      campo.addEventListener('keydown', e => { if (e.key === 'Enter') domanda.close('si'); });
    }
    if (!await risposta) return false;
    const codice = campo ? campo.value.trim() : '';
    if (!/^\d{6}$/.test(codice)) { errore = 'Il codice ha 6 cifre.'; continue; }
    const { ok, data } = await verify2FA(codice, u.accessToken).catch(() => ({ ok: false, data: { error: 'Connessione assente. Riprova.' } }));
    if (state.loggedUser !== u) return false;
    if (!ok || !data.authenticated) { errore = data.error || 'Codice sbagliato. Riprova con quello nuovo.'; continue; }
    state.adminMode = document.getElementById('admin-toggle').checked = true;
    renderSlots();
    return true;
  }
}

// ---------- 2FA VERIFY (toggle admin) ----------
function openAdmin2FAVerification(riuscita) {
  const foglio = apriFinestra(`
    <h2>Verifica amministratore</h2>
    <p class="meta">Scrivi il codice che vedi in Proton Authenticator.</p>
    <div class="name-field">
      <label for="admin-verify-code">Codice di 6 cifre</label>
      <input id="admin-verify-code" class="codice-campo" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code">
    </div>
    <div class="form-error" id="admin-verify-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm" id="admin-verify-confirm">Verifica</button></div>
  `);
  const campo = foglio.querySelector('#admin-verify-code');
  const errorEl = foglio.querySelector('#admin-verify-error');
  const confirmBtn = foglio.querySelector('#admin-verify-confirm');
  campo.focus();
  confirmBtn.addEventListener('click', async function () {
    const code = campo.value.trim();
    if (!/^\d{6}$/.test(code)) {
      errorEl.textContent = 'Il codice ha 6 cifre.';
      return;
    }
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Controllo…';
    errorEl.textContent = '';
    let esito;
    try { esito = await verify2FA(code, state.loggedUser.accessToken); }
    catch (e) { esito = { ok: false, data: { error: 'Connessione assente. Riprova.' } }; }
    if (!esito.ok || !esito.data.authenticated) {
      errorEl.textContent = esito.data.error || 'Codice sbagliato. Riprova con quello nuovo.';
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Verifica';
      return;
    }
    closeModal();
    if (esito.data.warning) showToast(esito.data.warning);
    riuscita();
  });
  // Appena ci sono tutte e sei le cifre parte da sola
  campo.addEventListener('input', () => { if (/^\d{6}$/.test(campo.value.trim()) && !confirmBtn.disabled) confirmBtn.click(); });
}

// ---------- 2FA MANAGEMENT ----------
export async function open2FAManagement() {
  apriFinestra(`
    <h2>Verifica in due passaggi</h2>
    <p class="meta">Oltre al PIN, chiede un codice del telefono prima di accendere la modalità amministratore.</p>
    <div id="2fa-status-container"><div class="user-list-empty">Carico…</div></div>
  `);
  await load2FAStatus();
}

async function load2FAStatus() {
  const statusContainer = document.getElementById('2fa-status-container');
  try {
    const payload = await getTotpStatus(state.loggedUser.accessToken);
    if (payload && payload.totp_enabled) {
      statusContainer.innerHTML = `
        <div class="riquadro ok"><b>Attiva</b>Il tuo account è protetto.</div>
        <button class="btn-cancel btn-pericolo" id="2fa-disable-btn" style="width:100%;">Disattiva</button>`;
      document.getElementById('2fa-disable-btn').addEventListener('click', open2FADisableModal);
    } else {
      statusContainer.innerHTML = `
        <div class="riquadro attenzione"><b>Non attiva</b>Attivala per proteggere il tuo account.</div>
        <button class="btn-confirm" id="2fa-setup-btn" style="width:100%;">Configura</button>
        <div id="2fa-setup-container" style="margin-top:16px;"></div>`;
      document.getElementById('2fa-setup-btn').addEventListener('click', start2FASetup);
    }
  } catch (e) {
    console.error('❌ Errore caricamento 2FA status:', e);
    if (statusContainer.isConnected) statusContainer.innerHTML = '<p class="form-error">Non riesco a leggere lo stato. Riprova.</p>';
  }
}

async function start2FASetup() {
  const setupContainer = document.getElementById('2fa-setup-container');
  setupContainer.innerHTML = '<div class="user-list-empty">Preparo il codice…</div>';

  const { ok, data } = await setup2FA(state.loggedUser.id, state.loggedUser.tipo, state.loggedUser.accessToken);
  if (!ok) {
    setupContainer.innerHTML = '<p class="form-error">' + escapeHtml(data.error || 'Configurazione non riuscita. Riprova.') + '</p>';
    return;
  }

  setupContainer.innerHTML = `
    <div class="riquadro" style="text-align:center;">
      <b>Inquadralo con Proton Authenticator</b>
      <img src="${data.qrCode}" alt="Codice QR per la verifica in due passaggi">
      Oppure scrivi a mano questo codice:
      <code>${data.secret}</code>
    </div>
    <div class="riquadro attenzione">
      <b>Codici di riserva</b>Salvali in un posto sicuro: servono se perdi il telefono.
      <code>${data.backupCodes.join('<br>')}</code>
    </div>
    <div class="name-field">
      <label for="2fa-confirm-code">Codice di 6 cifre che vedi ora nell'app</label>
      <input id="2fa-confirm-code" class="codice-campo" type="text" inputmode="numeric" maxlength="6" autocomplete="off">
    </div>
    <div class="form-error" id="2fa-setup-error" role="alert"></div>
    <button class="btn-confirm" id="2fa-setup-confirm" style="width:100%;">Attiva</button>
  `;
  document.getElementById('2fa-setup-confirm').addEventListener('click', async function () {
    const code = document.getElementById('2fa-confirm-code').value.trim();
    const errorEl = document.getElementById('2fa-setup-error');
    if (!/^\d{6}$/.test(code)) {
      errorEl.textContent = 'Il codice ha 6 cifre.';
      return;
    }
    this.disabled = true;
    this.textContent = 'Attivo…';
    errorEl.textContent = '';

    const { ok, data } = await verify2FASetup(state.loggedUser.id, state.loggedUser.tipo, code, state.loggedUser.accessToken);
    if (!ok) {
      errorEl.textContent = data.error || 'Codice sbagliato. Riprova con quello nuovo.';
      this.disabled = false;
      this.textContent = 'Attiva';
      return;
    }
    showToast('Verifica in due passaggi attivata');
    state.loggedUser.totp_enabled = true;
    mostraStato2FA();
    await load2FAStatus();
  });
}

function open2FADisableModal() {
  const foglio = apriFinestra(`
    <h2>Disattiva la verifica</h2>
    <p class="meta">Per confermare scrivi il codice di Proton Authenticator.</p>
    <div class="name-field">
      <label for="2fa-disable-code">Codice di 6 cifre</label>
      <input id="2fa-disable-code" class="codice-campo" type="text" inputmode="numeric" maxlength="6" autocomplete="off">
    </div>
    <div class="form-error" id="2fa-disable-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm btn-pericolo" id="2fa-disable-confirm">Disattiva</button></div>
  `);
  foglio.querySelector('input').focus();
  document.getElementById('2fa-disable-confirm').addEventListener('click', async function () {
    const code = document.getElementById('2fa-disable-code').value.trim();
    const errorEl = document.getElementById('2fa-disable-error');
    if (!/^\d{6}$/.test(code)) {
      errorEl.textContent = 'Il codice ha 6 cifre.';
      return;
    }
    this.disabled = true;
    this.textContent = 'Disattivo…';
    errorEl.textContent = '';

    const { ok, data } = await disable2FA(state.loggedUser.id, state.loggedUser.tipo, code, state.loggedUser.accessToken);
    if (!ok) {
      errorEl.textContent = data.error || 'Non riesco a disattivarla. Riprova.';
      this.disabled = false;
      this.textContent = 'Disattiva';
      return;
    }
    showToast('Verifica in due passaggi disattivata');
    state.loggedUser.totp_enabled = false;
    mostraStato2FA();
    closeModal();
  });
}

// Livello della tessera (Light…Gold, oppure Prova) per il badge: arriva dal server
async function caricaLivello() {
  const u = state.loggedUser;
  if (!u || !u.accessToken) return;
  const livello = await loadMioLivello(u.accessToken);
  if (state.loggedUser === u && livello) {
    u.livello = livello;
    renderUserBadge();
    renderTesseratoExpiry(); // di una prova l'avviso dice altro
  }
}
