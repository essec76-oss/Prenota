// ============================================================
// notifiche.js — Interruttore degli avvisi (admin e direttivo)
// ============================================================

import { state } from './state.js';
import { avvisi } from './api.js';
import { showToast } from './utils.js';
import { iPhone } from './viste.js';

const DISPONIBILI = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// L'iscrizione di questo dispositivo, se gli avvisi sono accesi
async function iscrizione() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function preparaAvvisi() {
  const token = state.loggedUser.accessToken;
  const interruttore = document.getElementById('avvisi-toggle');
  // Su iPhone gli avvisi esistono solo per l'app messa nella schermata Home
  document.getElementById('avvisi-riga').hidden = !DISPONIBILI && !iPhone();
  document.getElementById('avvisi-dove').textContent = iPhone() || /Android/.test(navigator.userAgent) ? 'telefono' : 'computer';
  document.getElementById('avvisi-testo').textContent = DISPONIBILI
    ? 'Una notifica a ogni nuova richiesta' : 'Su iPhone serve l\'app installata: si fa dal Circolo';
  interruttore.disabled = !DISPONIBILI;
  if (!DISPONIBILI) return;

  interruttore.onchange = async function () {
    const accesi = this.checked;
    this.disabled = true;
    try {
      await (accesi ? accendi(token) : spegni(token));
      showToast(accesi ? 'Avvisi accesi' : 'Avvisi spenti');
    } catch (e) {
      this.checked = !accesi;
      showToast(e instanceof TypeError ? 'Connessione assente. Riprova.' : e.message);
    }
    this.disabled = false;
  };

  const sub = Notification.permission === 'granted' ? await iscrizione() : null;
  interruttore.checked = !!sub;
  // Il browser ogni tanto cambia indirizzo al dispositivo: a ogni accesso si ripassa quello buono
  if (sub) avvisi({ azione: 'accendi', iscrizione: sub }, token).catch(() => {});
}

async function accendi(token) {
  // Il permesso va chiesto per primo: dopo un'attesa iPhone non riconosce più il tocco
  const permesso = await Notification.requestPermission();
  if (permesso === 'denied') throw new Error('Notifiche bloccate: sbloccale nelle impostazioni del browser.');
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
