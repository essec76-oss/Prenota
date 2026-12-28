// ============================================================
// api.js — Tutte le chiamate a Supabase (REST, Auth, Edge Functions, RPC)
// ============================================================

import { SUPABASE_URL, SUPABASE_KEY, SUPABASE_TABLE } from './config.js';
import { state } from './state.js';

// Resetta il PIN di un utente: pin_set = false, pin_hash = null
// Al prossimo login, l'utente sceglierà un nuovo PIN.
export async function resetUserPin(tableName, id, accessToken) {
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + tableName + '?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
      Authorization: 'Bearer ' + accessToken
    },
    body: JSON.stringify({
      pin_set: false,
      pin_hash: null
    })
  });
  return res.ok;
}

// ---------- AUTH ----------
export async function appLogin(codice, pin) {
  const res = await fetch(SUPABASE_URL + '/functions/v1/app-login', {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ codice, pin: pin || '' })
  });
  return res;
}

// ---------- BOOKINGS ----------
// Chi gioca lo vedono solo i tesserati entrati. Gli altri sanno solo quali orari sono occupati:
// i nomi non vengono nemmeno chiesti al database.
const COLONNE_PUBBLICHE = 'id,field,date,time,modalita';
const COLONNE_TESSERATI = COLONNE_PUBBLICHE + ',names,prenotato_da,tipo_prenotante,tesserato_id,ospite_id';

// Restituisce le righe, oppure undefined se la sessione è finita (ci pensa auth.js a uscire e ridisegnare)
async function leggiPrenotazioni(filtro) {
  const token = state.loggedUser && state.loggedUser.accessToken;
  const headers = { apikey: SUPABASE_KEY };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE
    + '?select=' + (token ? COLONNE_TESSERATI : COLONNE_PUBBLICHE) + filtro, { headers });
  if (res.status === 401 && token) {
    window.dispatchEvent(new Event('sessione-finita'));
    return undefined;
  }
  if (!res.ok) throw new Error('fetch failed');
  return await res.json();
}

export async function loadBookings(key, field) {
  try {
    const rows = await leggiPrenotazioni('&field=eq.' + encodeURIComponent(field) + '&date=eq.' + encodeURIComponent(key));
    if (!rows) return undefined;
    const data = {};
    rows.forEach(r => {
      data[r.time] = {
        id: r.id,
        names: (r.names || '').split(',').map(s => s.trim()).filter(Boolean),
        prenotato_da: r.prenotato_da || '',
        tipo_prenotante: r.tipo_prenotante || 'ospite',
        tesserato_id: r.tesserato_id,
        ospite_id: r.ospite_id,
        modalita: r.modalita || null
      };
    });
    state.bookingsCache[key] = data;
    return data;
  } catch (e) {
    console.error('Errore caricamento orari:', e);
    return null;
  }
}

// Prenotazioni da oggi in poi, su tutti e due i campi (per la schermata Partite); alla stessa ora prima il tennis
export async function loadPrenotazioniFuture() {
  try {
    const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
    const rows = await leggiPrenotazioni('&date=gte.' + oggi + '&order=date.asc,time.asc,field.desc');
    return rows && rows.map(r => ({ ...r, names: (r.names || '').split(',').map(s => s.trim()).filter(Boolean) }));
  } catch (e) {
    console.error('Errore caricamento partite:', e);
    return null;
  }
}

export async function loadMonthDates(field, year, month, padFn, finita) {
  const start = year + '-' + padFn(month + 1) + '-01';
  const nextMonth = new Date(year, month + 1, 1);
  const end = nextMonth.getFullYear() + '-' + padFn(nextMonth.getMonth() + 1) + '-01';
  try {
    const url = SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE
      + '?select=date,time,modalita&field=eq.' + encodeURIComponent(field)
      + '&date=gte.' + start + '&date=lt.' + end;
    const res = await fetch(url, { headers: { apikey: SUPABASE_KEY } });
    if (!res.ok) return new Map();
    const rows = await res.json();
    const countMap = new Map();
    rows.filter(r => !finita(r)).forEach(r => {
      const entry = countMap.get(r.date) || { count: 0, torneo: false, allenamento: false };
      entry.count += 1;
      if (r.modalita === 'torneo') entry.torneo = true;
      if (r.modalita === 'allenamento') entry.allenamento = true;
      countMap.set(r.date, entry);
    });
    return countMap;
  } catch (e) {
    return new Map();
  }
}

// Chi prenota viene identificato dal token di sessione, non dal codice.
export async function createBooking(payload, accessToken) {
  const res = await fetch(SUPABASE_URL + '/functions/v1/create-booking-secure', {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + (accessToken || ''),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, status: res.status, data };
}

// Il server riconosce chi chiede dalla sessione. keepalive: arriva anche se si chiude subito l'app
const cancellazioni = (accessToken, corpo) => fetch('/api/cancella-prenotazione', {
  method: corpo ? 'POST' : 'GET',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
  body: corpo && JSON.stringify(corpo),
  keepalive: true
});

// Cancella una prenotazione: può farlo chi gioca, o l'admin. Restituisce { avvisati } (gli altri giocatori),
// false se non c'era già più, oppure undefined se la sessione è finita (ci pensa auth.js)
export async function deleteBooking(bookingId, accessToken) {
  const res = await cancellazioni(accessToken, { id: bookingId });
  if (res.status === 401) {
    window.dispatchEvent(new Event('sessione-finita'));
    return undefined;
  }
  if (res.status === 404) return false;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Non riesco a cancellare la prenotazione. Riprova.');
  return data;
}

// Prenotazioni in cui gioco, cancellate da un altro: il server le tiene finché non le ho lette
export async function loadCancellate(accessToken) {
  try {
    const res = await cancellazioni(accessToken);
    return res.ok ? (await res.json()).cancellate : [];
  } catch (e) {
    return [];
  }
}
export const segnaCancellateLette = (letti, accessToken) => cancellazioni(accessToken, { letti }).catch(() => {});

// ---------- KEYBOX ----------
export async function loadKeyboxCodes(accessToken) {
  try {
    const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
    if (accessToken) headers['Authorization'] = 'Bearer ' + accessToken;
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_keybox_codes', {
      method: 'POST',
      headers: headers,
      body: '{}'
    });
    if (!res.ok) throw new Error('fetch failed');
    const data = await res.json();
    return {
      tennis: (data && data.tennis) || null,
      padel: (data && data.padel) || null
    };
  } catch (e) {
    return { tennis: null, padel: null };
  }
}

// Campi con una partita in corso o che inizia entro un'ora: { tennis: fino a quando, padel: … }.
// Lì il codice non si cambia; se questa lettura non riesce lo dice comunque il server quando si salva
export async function loadKeyboxInUso(accessToken) {
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/keybox_in_uso', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
      body: '{}'
    });
    return res.ok ? Object.fromEntries((await res.json()).map(r => [r.campo, r.fino])) : {};
  } catch (e) {
    return {};
  }
}

// Codice Key Box di una prenotazione: il server lo dà solo ai tesserati in campo, da un'ora prima della partita
// alla fine (all'admin sempre). Risponde { codice, visibile_dal }, con codice vuoto se è presto, oppure null
export async function loadKeyboxForBooking(bookingId, accessToken) {
  if (!accessToken || !bookingId) return null;
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_keybox_giocatori', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
      body: JSON.stringify({ p_booking_id: bookingId })
    });
    return res.ok ? await res.json() : null;
  } catch (e) {
    return null;
  }
}

// ---------- GIOCATORI ----------
// Tesserati attivi con la tessera valida il giorno della partita: chi è scaduto torna in elenco appena rinnova.
// L'elenco è riservato a chi ha fatto il login: serve il token della sessione.
export async function loadAllPlayers(giorno, accessToken) {
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_giocatori_del_giorno', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
      body: JSON.stringify({ p_giorno: giorno })
    });
    if (!res.ok) throw new Error('fetch failed');
    return { tesserati: await res.json() };
  } catch (e) {
    console.error('Errore caricamento giocatori:', e);
    return { tesserati: [], errore: true };
  }
}

// Chi ha già 4 attività in programma, con quante ne ha: Map nome -> numero. Al direttivo e agli admin il
// server risponde con un elenco vuoto, perché possono scegliere tutti. Se non risponde l'elenco dei
// giocatori funziona lo stesso: la regola si ricontrolla alla conferma (create-booking-secure)
export async function loadAlLimite(accessToken) {
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_giocatori_al_limite', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
      body: '{}'
    });
    if (!res.ok) throw new Error('fetch failed');
    return new Map((await res.json()).map(u => [u.nome + ' ' + u.cognome, u.attivita]));
  } catch (e) {
    console.error('Errore caricamento limiti:', e);
    return new Map();
  }
}

// ---------- ADMIN ----------
// Pagamenti e prove, e per il direttivo l'elenco senza codici né PIN, li prepara il server (api/create-user.js).
// L'elenco completo l'admin lo prende dal database. Risponde { tesserati, pagamenti, prove, incassano }
export async function loadAdminUsers(accessToken, direttivo) {
  const [server, completo] = await Promise.all([
    fetch('/api/create-user', { headers: { Authorization: 'Bearer ' + accessToken } }).then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Errore caricamento utenti');
      return data;
    }),
    direttivo ? null : elencoCompleto(accessToken)
  ]);
  return { ...server, tesserati: completo || server.tesserati };
}

async function elencoCompleto(accessToken) {
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_admin_tesserati', {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken
    },
    body: '{}'
  });
  if (!res.ok) throw new Error('Errore caricamento utenti');
  return await res.json();
}

// Livello del tesserato collegato (badge)
export async function loadMioLivello(accessToken) {
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/mio_livello', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
      body: '{}'
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

// Livello calcolato dal server (stessa regola usata ovunque)
export async function anteprimaLivello(inizio, scadenza, accessToken) {
  if (!inizio || !scadenza) return null;
  try {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/livello_tessera', {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + accessToken
      },
      body: JSON.stringify({ p_inizio: inizio, p_scadenza: scadenza })
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

// ---------- RICHIESTE ----------
export async function loadRichieste(filtroStato, accessToken) {
  const url = '/api/richieste' + (filtroStato ? '?stato=' + encodeURIComponent(filtroStato) : '');
  const res = await fetch(url, {
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

export async function inviaRichiesta(payload) {
  const res = await fetch('/api/richieste', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

// altro: quello che serve all'azione, per esempio { a, da } per 'assegna' (l'elenco è in api/richieste.js)
export async function aggiornaRichiesta(id, azione, accessToken, altro) {
  const res = await fetch('/api/richieste', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken
    },
    body: JSON.stringify({ ...altro, id, azione })
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

// ---------- AVVISI SUL TELEFONO ----------
// Senza corpo chiede la chiave per iscriversi, con il corpo accende o spegne
export async function avvisi(corpo, accessToken) {
  const res = await fetch('/api/notifiche', {
    method: corpo ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || 'Avvisi non disponibili in questo momento. Riprova.');
  return data;
}

// ---------- 2FA ----------
export async function verify2FA(code, accessToken) {
  const res = await fetch('/api/2fa-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + accessToken },
    body: JSON.stringify({ code })
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

export async function setup2FA(userId, tipo, accessToken) {
  const res = await fetch('/api/2fa-setup', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + accessToken
    },
    body: JSON.stringify({ userId, tipo })
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

export async function verify2FASetup(userId, tipo, code, accessToken) {
  const res = await fetch('/api/2fa-verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + accessToken
    },
    body: JSON.stringify({ userId, tipo, code })
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

export async function disable2FA(userId, tipo, code, accessToken) {
  const res = await fetch('/api/2fa-disable', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + accessToken
    },
    body: JSON.stringify({ userId, tipo, code })
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

export async function getTotpStatus(accessToken) {
  const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_totp_status', {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken
    },
    body: '{}'
  });
  if (!res.ok) throw new Error('Errore caricamento status');
  return await res.json();
}

// ---------- KEYBOX UPDATE ----------
export async function updateKeybox(codiceTennis, codicePadel, accessToken) {
  const res = await fetch('/api/update-keybox', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken
    },
    body: JSON.stringify({
      codice_keybox_tennis: codiceTennis,
      codice_keybox_padel: codicePadel
    })
  });
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

// ---------- GESTIONE UTENTI (admin, tramite server) ----------
export async function adminCreateUser(payload, accessToken) {
  const res = await fetch('/api/create-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
    body: JSON.stringify(payload)
  });
  let data; try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

export async function adminUpdateUser(payload, accessToken) {
  const res = await fetch('/api/update-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
    body: JSON.stringify({ azione: 'update', ...payload })
  });
  let data; try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}

export async function adminDeleteUser(id, tipo, accessToken) {
  const res = await fetch('/api/update-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken },
    body: JSON.stringify({ azione: 'delete', id, tipo })
  });
  let data; try { data = await res.json(); } catch (_) { data = {}; }
  return { ok: res.ok, data };
}
