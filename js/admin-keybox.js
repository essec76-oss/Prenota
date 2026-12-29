// ============================================================
// admin-keybox.js — Gestione codici Key Box (admin)
// ============================================================
// Un codice si cambia in ogni momento in cui nessuno lo sta usando, e vale subito. Lo usa chi gioca, da un'ora
// prima dell'inizio a mezz'ora dopo: quindi dalla mezz'ora di gioco in poi si può, se il turno dopo è vuoto.
// Decide il database (get_keybox_stato e cambia_keybox); qui si legge da che ora a che ora.
// ============================================================

import { state } from './state.js';
import { showToast, escapeHtml } from './utils.js';
import { apriFinestra, conferma } from './finestre.js';
import { gestioneKeybox } from './api.js';

const CAMPI = { tennis: 'Tennis', padel: 'Padel' };
const ROMA = { timeZone: 'Europe/Rome' };
const giorno = quando => quando.toLocaleDateString('it-IT', { ...ROMA, weekday: 'long', day: 'numeric', month: 'long' });

// «alle 19:00», «dalle 17:30»; se non è oggi anche il giorno: «alle 8:30 di giovedì 31 dicembre»
function ora(prep, iso) {
  const quando = new Date(iso);
  return prep + ' ' + quando.toLocaleTimeString('it-IT', { ...ROMA, hour: '2-digit', minute: '2-digit' })
    + (giorno(quando) === giorno(new Date()) ? '' : ' di ' + giorno(quando));
}

function quandoSiPuo(c) {
  if (!c.libero) return 'Lo sta usando chi gioca. Puoi cambiarlo ' + ora('dalle', c.da) + (c.a ? ' ' + ora('alle', c.a) : ' in poi') + '.';
  return 'Puoi cambiarlo adesso' + (c.a ? ', fino ' + ora('alle', c.a) : '') + '.'
    + (c.in_corso_fino ? ' C\'è una partita in corso: chi gioca vedrà quello nuovo fino ' + ora('alle', c.in_corso_fino) + '.' : '');
}

export async function openKeyboxManagement() {
  const { ok, data, errore } = await gestioneKeybox(state.loggedUser.accessToken);
  if (ok) disegna(data); else showToast(errore);
}

function disegna(codici, errore = '') {
  const foglio = apriFinestra(`
    <h2>Codici Key Box</h2>
    <p class="meta">Il codice nuovo vale subito. Cambialo prima qui e subito dopo sulla cassetta.</p>
    ${Object.keys(CAMPI).map(campo => {
      const c = codici[campo];
      return `<h3>${CAMPI[campo]}</h3>
        <div class="codice-riga"><b>In uso adesso</b><span class="numero">${escapeHtml(c.adesso || '—')}</span></div>
        <p class="keybox-quando">${quandoSiPuo(c)}</p>`
        + (c.libero ? `<div class="name-field"><label for="keybox-${campo}">Codice nuovo</label>
            <input id="keybox-${campo}" class="codice-campo" type="text" maxlength="10" autocomplete="off"></div>` : '');
    }).join('')}
    <div class="form-error" id="keybox-error" role="alert">${escapeHtml(errore)}</div>
    ${codici.tennis.libero || codici.padel.libero ? '<div class="modal-actions"><button class="btn-confirm" id="keybox-save">Cambia adesso</button></div>' : ''}
  `);
  const tasto = foglio.querySelector('#keybox-save');
  if (tasto) tasto.addEventListener('click', async () => {
    const nuovi = {};
    Object.keys(CAMPI).forEach(campo => {
      const valore = (foglio.querySelector('#keybox-' + campo) || {}).value;
      if (valore && valore.trim()) nuovi[campo] = valore.trim();
    });
    const quali = Object.keys(nuovi);
    foglio.querySelector('#keybox-error').textContent = quali.length ? '' : 'Scrivi il codice nuovo. Se lasci vuoto resta quello di adesso.';
    if (!quali.length) return;
    const si = await conferma({
      titolo: quali.length > 1 ? 'Cambiare i due codici?' : 'Cambiare il codice?',
      testo: quali.map(campo => CAMPI[campo] + ': da ' + (codici[campo].adesso || '—') + ' a ' + nuovi[campo] + '.').join('\n') + '\nVale subito: poi cambia anche la cassetta.',
      si: 'Cambia'
    });
    if (si) cambia(tasto, codici, nuovi);
  });
}

// Alla fine ridisegna quello che c'è davvero nel database
async function cambia(tasto, codici, nuovi) {
  tasto.disabled = true;
  const errori = [];
  for (const campo in nuovi) {
    const { ok, data, errore } = await gestioneKeybox(state.loggedUser.accessToken, { campo, codice: nuovi[campo] });
    if (ok) codici = data; else errori.push(errore);
  }
  if (!tasto.isConnected) return;
  disegna(codici, errori.join(' '));
  if (!errori.length) showToast('Fatto. Ora cambia anche la cassetta');
}
