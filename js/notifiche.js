// ============================================================
// notifiche.js — Interruttore degli avvisi (admin e direttivo)
// ============================================================

import { state } from './state.js';
import { avvisi } from './api.js';
import { showToast } from './utils.js';
import { conferma } from './finestre.js';
import { iPhone, installata } from './viste.js';

const DISPONIBILI = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const android = /Android/.test(navigator.userAgent);
const BLOCCATE = 'bloccate';

// Si ricorda che su questo dispositivo gli avvisi erano accesi: se spariscono da soli, chi entra lo vede.
// Succede per esempio installando l'app dopo averli accesi nel browser, perché Android le dà un permesso a parte.
const eranoAccesi = () => { try { return localStorage.getItem('avvisiAccesi') === '1'; } catch (e) { return false; } };
function ricorda(accesi) {
  try { if (accesi) localStorage.setItem('avvisiAccesi', '1'); else localStorage.removeItem('avvisiAccesi'); } catch (e) { /* memoria non disponibile */ }
}

// L'iscrizione di questo dispositivo, se gli avvisi sono accesi
async function iscrizione() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function preparaAvvisi() {
  const utente = state.loggedUser;
  const token = utente.accessToken;
  const interruttore = document.getElementById('avvisi-toggle');
  const riquadro = document.getElementById('avvisi-spenti');
  const dove = iPhone() || android ? 'telefono' : 'computer';
  // Su iPhone gli avvisi esistono solo per l'app messa nella schermata Home
  document.getElementById('avvisi-riga').hidden = !DISPONIBILI && !iPhone();
  document.getElementById('avvisi-dove').textContent = dove;
  document.getElementById('avvisi-spenti-testo').textContent = 'Non arrivano più su questo ' + dove;
  document.getElementById('avvisi-testo').textContent = DISPONIBILI
    ? (utente.is_admin ? 'A ogni nuova richiesta, e a ogni tessera, prova o pagamento segnati dal direttivo' : 'Una notifica a ogni nuova richiesta') : 'Su iPhone serve l\'app installata: si fa dal Circolo';
  interruttore.disabled = !DISPONIBILI;
  if (!DISPONIBILI) return;

  const cambia = async (accesi, tasto) => {
    tasto.disabled = true;
    try {
      await (accesi ? accendi(token) : spegni(token));
      ricorda(accesi);
      interruttore.checked = accesi;
      riquadro.hidden = true;
      showToast(accesi ? 'Avvisi accesi' : 'Avvisi spenti');
    } catch (e) {
      interruttore.checked = !accesi;
      if (e.message === BLOCCATE) conferma({ titolo: 'Notifiche bloccate', testo: comeSbloccare(), si: 'Ho capito', no: '' });
      else showToast(e instanceof TypeError ? 'Connessione assente. Riprova.' : e.message);
    }
    tasto.disabled = false;
  };
  interruttore.onchange = () => cambia(interruttore.checked, interruttore);
  document.getElementById('avvisi-riaccendi').onclick = e => cambia(true, e.currentTarget);
  document.getElementById('avvisi-lascia').onclick = () => { ricorda(false); riquadro.hidden = true; };

  const sub = Notification.permission === 'granted' ? await iscrizione() : null;
  if (state.loggedUser !== utente) return;
  interruttore.checked = !!sub;
  riquadro.hidden = !!sub || !eranoAccesi();
  if (!sub) return;
  ricorda(true);
  // Il browser ogni tanto cambia indirizzo al dispositivo: a ogni accesso si ripassa quello buono
  avvisi({ azione: 'accendi', iscrizione: sub }, token).catch(() => {});
}

// Dopo un rifiuto il permesso non si può più chiedere: si dà solo dalle impostazioni
function comeSbloccare() {
  if (iPhone()) return 'Attivale in Impostazioni, Notifiche, TC Nulvi. Poi riprova.';
  if (android && installata()) return 'Tieni premuta l\'icona dell\'app, apri le informazioni e attiva le notifiche. Poi riprova.';
  return 'Sbloccale nelle impostazioni del browser per questo sito. Poi riprova.';
}

async function accendi(token) {
  // Il permesso va chiesto per primo: dopo un'attesa iPhone non riconosce più il tocco
  const permesso = await Notification.requestPermission();
  if (permesso === 'denied') throw new Error(BLOCCATE);
  if (permesso !== 'granted') throw new Error('Senza il permesso gli avvisi non possono arrivare.');

  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { chiave } = await avvisi(null, token);
  const vecchia = await reg.pushManager.getSubscription();
  if (vecchia) await vecchia.unsubscribe();
  const nuova = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: Uint8Array.from(atob(chiave.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  });
  try {
    await avvisi({ azione: 'accendi', iscrizione: nuova, prova: true }, token);
  } catch (e) {
    await nuova.unsubscribe();
    throw e;
  }
}

async function spegni(token) {
  const sub = await iscrizione();
  if (!sub) return;
  await avvisi({ azione: 'spegni', iscrizione: sub }, token);
  await sub.unsubscribe();
}
