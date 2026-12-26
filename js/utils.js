// ============================================================
// utils.js — Utility generiche
// ============================================================

export function setLoginPinVisible(visible) {
  const el = document.getElementById('pin-field');
  if (!el) return;
  el.style.display = visible ? 'block' : 'none';
  document.getElementById('senza-tessera').hidden = visible; // chi arriva al PIN la tessera ce l'ha
  const pinInput = document.getElementById('login-pin');
  if (pinInput) { pinInput.value = ''; segnaCasella(pinInput); }
}

// Le sei caselle del PIN dietro al campo vero; quella da riempire è evidenziata
export function pinHtml(attributi) {
  return '<div class="pin-caselle">' + '<i></i>'.repeat(6) + '<input type="password" inputmode="numeric" maxlength="6" ' + attributi + '></div>';
}
export function segnaCasella(input) {
  input.parentElement.querySelectorAll('i').forEach((c, i) => c.classList.toggle('ora', i === Math.min(input.value.length, 5)));
}

export function pad(n) {
  return n.toString().padStart(2, '0');
}

export function dateKey(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

export function fmtTime(h) {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return pad(hh) + ':' + pad(mm);
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// "giovedì 24 dicembre" da '2026-12-24'; oggi e domani per nome
export function giornoEsteso(key) {
  return new Date(key + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}
export function giornoVicino(key) {
  const domani = new Date();
  domani.setDate(domani.getDate() + 1);
  if (key === dateKey(new Date())) return 'Oggi';
  if (key === dateKey(domani)) return 'Domani';
  return giornoEsteso(key);
}

// Icona del set in index.html
export function ico(nome, classe = '') {
  return '<svg class="i ' + classe + '" aria-hidden="true"><use href="#i-' + nome + '"/></svg>';
}

export function fmtData(iso) {
  return iso ? iso.split('-').reverse().join('/') : 'Nessuna';
}

export function piuGiorni(iso, n) {
  return new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
}

export function iniziali(nome) {
  const p = String(nome || '').replace(' (ospite)', '').trim().split(/\s+/);
  return ((p[0] || '').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
}

let toastTimer = null;
export function showToast(msg) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  root.innerHTML = '<div class="toast">' + escapeHtml(msg) + '</div>';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { root.innerHTML = ''; }, 2800);
}

// Numero per i link di WhatsApp: solo cifre, prefisso compreso. Vuoto per i fissi italiani
export function numeroWhatsApp(telefono) {
  let n = String(telefono || '').replace(/[^\d+]/g, '').replace(/^00/, '+');
  if (/^3\d{8,9}$/.test(n)) n = '+39' + n; // le richieste più vecchie non hanno il prefisso
  if (n.startsWith('+39') && !/^\+393\d{8,9}$/.test(n)) return '';
  return /^\+[1-9]\d{7,14}$/.test(n) ? n.slice(1) : '';
}

// ---------- COPIA E CONDIVIDI ----------
export async function copiaTesto(testo) {
  try {
    await navigator.clipboard.writeText(testo);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = testo;
    ta.style.cssText = 'position:fixed;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { /* niente appunti */ }
    ta.remove();
    return ok;
  }
}

// Apre il menu «Condividi» del telefono; dove non c'è copia il testo
export async function condividi(dati, copiato) {
  if (navigator.share) {
    try { await navigator.share(dati); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const ok = await copiaTesto([dati.text, dati.url].filter(Boolean).join(' '));
  showToast(ok ? copiato : 'Copia non riuscita');
}
