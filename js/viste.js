// ============================================================
// viste.js — Le schermate, la barra in basso e l'installazione sul telefono
// ============================================================

import { state } from './state.js';
import { ico, showToast } from './utils.js';
import { apriFinestra } from './finestre.js';

const TITOLI = { prenota: '', partite: 'Partite', circolo: 'Circolo', profilo: 'Profilo', gestione: 'Gestione' };
const scorrimento = {};
const suTelefono = window.matchMedia('(pointer:coarse)');
let ritorno = null;

export function vaiA(vista) {
  // Come nelle app: ritoccare la sezione aperta riporta in cima
  if (vista === state.vista) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  scorrimento[state.vista] = window.scrollY;
  state.vista = vista;
  document.body.dataset.vista = vista;
  document.querySelectorAll('.vista').forEach(v => { v.hidden = v.id !== 'vista-' + vista; });
  document.querySelectorAll('#barra button').forEach(b => {
    if (b.dataset.vista === vista) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.getElementById('nome-vista').textContent = TITOLI[vista];
  window.scrollTo(0, scorrimento[vista] || 0);

  if (vista === 'partite') import('./partite.js').then(m => m.renderPartite());
  if (vista === 'prenota') {
    import('./slots.js').then(m => m.renderSlots());
    import('./calendar.js').then(m => m.updateBookingDots());
  }

  // Tasto Indietro del telefono: da un'altra sezione torna a Prenota invece di uscire dall'app
  if (ritorno) { ritorno.destroy(); ritorno = null; }
  if (vista !== 'prenota' && suTelefono.matches && 'CloseWatcher' in window) {
    ritorno = new CloseWatcher();
    ritorno.onclose = () => { ritorno = null; vaiA('prenota'); };
  }
}

export function setupViste() {
  document.querySelectorAll('#barra button').forEach(b => b.addEventListener('click', () => vaiA(b.dataset.vista)));
  // Scorrendo, in Prenota la riga col nome resta ferma e i campi le passano sotto: le serve uno sfondo (css/style.css)
  window.addEventListener('scroll', () => document.body.classList.toggle('scorsa', window.scrollY > 0), { passive: true });
  // Con la tastiera aperta la barra in basso si toglie di mezzo. Per rimetterla si guarda ogni tanto dov'è il cursore,
  // senza aspettare il focusout: se la casella sparisce mentre c'è sopra una finestra del telefono (le password
  // salvate, entrando) non arriva, e la barra restava nascosta. Un attimo dopo, mai durante il tocco: se si è
  // toccato un pulsante, non deve spostarsi sotto il dito
  const scrive = el => suTelefono.matches && !!el && el.matches('input:not([type=checkbox]),textarea');
  let controllo;
  document.addEventListener('focusin', e => {
    if (!scrive(e.target)) return;
    document.body.classList.add('tastiera');
    clearInterval(controllo);
    controllo = setInterval(() => {
      if (scrive(document.activeElement)) return;
      clearInterval(controllo);
      document.body.classList.remove('tastiera');
    }, 250);
  });
}

// ---------- INSTALLAZIONE ----------
let invito = null; // richiesta di installazione offerta da Chrome
export const installata = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

function aggiornaInstalla() {
  const possibile = !installata() && !!(invito || iPhone());
  let rifiutato = false;
  try { rifiutato = localStorage.getItem('installaNo') === '1'; } catch (e) { /* memoria non disponibile */ }
  document.getElementById('gruppo-installa').hidden = !possibile;
  document.getElementById('invito-installa').hidden = !possibile || rifiutato || !suTelefono.matches;
}

async function installa() {
  if (invito) {
    const richiesta = invito;
    richiesta.prompt();
    const { outcome } = await richiesta.userChoice;
    if (outcome === 'accepted') invito = null;
    aggiornaInstalla();
    return;
  }
  apriFinestra(`
    <h2>Metti l'app sul telefono</h2>
    <p class="meta">Su iPhone si fa da Safari, in due passaggi.</p>
    <ul class="passi">
      <li>${ico('iphone')}<span>Tocca <b>Condividi</b>, il quadrato con la freccia in su.</span></li>
      <li>${ico('piu')}<span>Scorri e scegli <b>Aggiungi alla schermata Home</b>.</span></li>
    </ul>`);
}

export function setupInstalla() {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); invito = e; aggiornaInstalla(); });
  window.addEventListener('appinstalled', () => { invito = null; aggiornaInstalla(); showToast('App installata: la trovi tra le altre app.'); });
  document.getElementById('invito-si').addEventListener('click', installa);
  document.getElementById('riga-installa').addEventListener('click', installa);
  document.getElementById('invito-no').addEventListener('click', () => {
    try { localStorage.setItem('installaNo', '1'); } catch (e) { /* memoria non disponibile */ }
    aggiornaInstalla();
  });
  aggiornaInstalla();
}
