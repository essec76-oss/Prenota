// ============================================================
// pin.js — Gestione PIN (scelta, generazione, cambio)
// ============================================================

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { state } from './state.js';
import { showToast, escapeHtml, pinHtml, segnaCasella } from './utils.js';
import { apriFinestra, closeModal } from './finestre.js';

// Lista nera PIN troppo banali
const PIN_NERI = [
  '000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999',
  '123456', '654321', '123123', '112233', '121212', '012345', '543210',
  '123450', '098765', '101010', '202020', '131313'
];

export function isPinValido(pin) {
  if (!/^\d{6}$/.test(pin)) return { ok: false, motivo: 'Il PIN deve avere 6 cifre.' };
  if (PIN_NERI.includes(pin)) return { ok: false, motivo: 'Questo PIN è troppo semplice. Scegline un altro.' };
  // Blocca anche 6 cifre tutte uguali o sequenze troppo ovvie
  const cifre = pin.split('');
  if (cifre.every(c => c === cifre[0])) return { ok: false, motivo: 'Il PIN non può avere tutte le cifre uguali.' };
  return { ok: true };
}

export function generaPinCasuale() {
  let pin;
  do {
    pin = '';
    for (let i = 0; i < 6; i++) pin += Math.floor(Math.random() * 10);
  } while (!isPinValido(pin).ok);
  return pin;
}

// Imposta il PIN su Supabase Auth per l'utente loggato.
// Deve essere già loggato (ha accessToken).
export async function impostaPin(codice, pin) {
  if (!state.loggedUser || !state.loggedUser.accessToken) {
    return { ok: false, error: 'Sessione non attiva. Rifai il login.' };
  }

  // Edge Function 'set-pin': il codice viene preso dalla sessione (token),
  // il server salva l'hash del PIN e pin_set = true.
  try {
    const res = await fetch(SUPABASE_URL + '/functions/v1/set-pin', {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': 'Bearer ' + state.loggedUser.accessToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ pin })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      return { ok: false, error: data.error || 'Errore impostazione PIN' };
    }
  } catch (e) {
    return { ok: false, error: 'Connessione assente. Riprova.' };
  }

  // Aggiorna lo stato locale
  state.loggedUser.pin_set = true;
  try { localStorage.setItem('lastLoginConPin', '1'); } catch (e) {}
  return { ok: true };
}

// Mostra la schermata "scegli PIN" in modale.
// `obbligatorio = true` → non si può chiudere senza scegliere.
// `onComplete` viene chiamato con true e il PIN quando l'utente l'ha scelto.
export function mostraSceltaPin(obbligatorio, onComplete) {
  const nome = state.loggedUser ? state.loggedUser.nome : '';
  const campo = (id, etichetta) => `
    <div class="name-field">
      <label for="${id}">${etichetta}</label>
      ${pinHtml(`id="${id}" autocomplete="new-password"`)}
    </div>`;

  apriFinestra(`
    <h2>${escapeHtml(nome)}, scegli il tuo PIN</h2>
    <p class="meta">Sei cifre da mettere ogni volta che entri, insieme al tuo codice. Evita la data di nascita e sequenze come 123456.</p>
    ${campo('pin-nuovo', 'Nuovo PIN')}
    ${campo('pin-conferma', 'Ripetilo')}
    <button type="button" class="collegamento" id="pin-genera" style="margin:0 0 4px;">Generane uno per me</button>
    <div class="form-error" id="pin-error" role="alert"></div>
    <div class="modal-actions"><button class="btn-confirm" id="pin-salva">Salva il PIN</button></div>
  `, { obbligatoria: obbligatorio, larga: 480, annulla: () => { closeModal(); if (typeof onComplete === 'function') onComplete(false); } });

  const nuovoEl = document.getElementById('pin-nuovo');
  const confermaEl = document.getElementById('pin-conferma');
  const errorEl = document.getElementById('pin-error');
  const salvaBtn = document.getElementById('pin-salva');

  // Solo cifre
  [nuovoEl, confermaEl].forEach(el => {
    el.addEventListener('input', function () {
      this.value = this.value.replace(/\D/g, '').slice(0, 6);
      segnaCasella(this);
    });
    segnaCasella(el);
  });

  nuovoEl.focus();

  document.getElementById('pin-genera').addEventListener('click', function () {
    const pin = generaPinCasuale();
    nuovoEl.value = pin;
    confermaEl.value = pin;
    [nuovoEl, confermaEl].forEach(segnaCasella);
    errorEl.textContent = 'Il tuo PIN è ' + pin + '. Scrivilo in un posto sicuro.';
    errorEl.style.color = 'var(--ok)';
  });

  // Salva
  salvaBtn.addEventListener('click', async function () {
    const pin1 = nuovoEl.value.trim();
    const pin2 = confermaEl.value.trim();

    if (pin1 !== pin2) {
      errorEl.textContent = 'I due PIN non coincidono.';
      errorEl.style.color = '';
      return;
    }

    const validazione = isPinValido(pin1);
    if (!validazione.ok) {
      errorEl.textContent = validazione.motivo;
      errorEl.style.color = '';
      return;
    }

    errorEl.textContent = '';
    salvaBtn.disabled = true;
    salvaBtn.textContent = 'Salvo…';

    const result = await impostaPin(state.loggedUser.codice, pin1);
    if (!result.ok) {
      errorEl.textContent = result.error;
      errorEl.style.color = '';
      salvaBtn.disabled = false;
      salvaBtn.textContent = 'Salva il PIN';
      return;
    }

    closeModal();
    showToast('PIN salvato');
    if (typeof onComplete === 'function') onComplete(true, pin1);
  });
}
