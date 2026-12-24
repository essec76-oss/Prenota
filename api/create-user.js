// ============================================================
// API Route Vercel — Creazione di tesserati (solo admin)
// ============================================================
// Verifica che chi chiama sia un tesserato con is_admin = true,
// genera un codice univoco e inserisce la riga in Tesserati/Ospiti.
// ============================================================

const { randomInt } = require('crypto');

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const { isAdminVerificato, sessionIdDaToken } = require('../lib/admin-check.js');
const CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

function casuale(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += CHARS.charAt(randomInt(CHARS.length));
  return s;
}

// Tesserato: 't' + 11 caratteri (12 totali). Ospite: 'o' + 7 caratteri (8 totali).
async function generaCodiceUnivoco(tipo) {
  const tabella = tipo === 'tesserato' ? 'Tesserati' : 'Ospiti';
  for (let tentativo = 0; tentativo < 20; tentativo++) {
    const codice = (tipo === 'tesserato' ? 't' + casuale(11) : 'o' + casuale(7));
    const r = await fetch(
      SUPABASE_URL + '/rest/v1/' + tabella + '?select=id&codice=eq.' + encodeURIComponent(codice),
      { headers: { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY } }
    );
    if (!r.ok) throw new Error('Errore verifica codice');
    const esistenti = await r.json();
    if (!esistenti.length) return codice;
  }
  throw new Error('Impossibile generare un codice univoco dopo 20 tentativi');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metodo non consentito' });
  }
  if (!SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Configurazione server incompleta (manca SUPABASE_SERVICE_ROLE_KEY)' });
  }

  try {
    // 1) Chi chiama?
    const authHeader = req.headers['authorization'] || '';
    const userToken = authHeader.replace(/^Bearer\s+/i, '');
    if (!userToken) {
      return res.status(401).json({ error: 'Devi essere autenticato.' });
    }
    const userRes = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + userToken }
    });
    if (!userRes.ok) {
      return res.status(401).json({ error: 'Sessione non valida. Rifai il login.' });
    }
    const authUser = await userRes.json();

    // 2) È un admin?
    // (admin attivo e, se ha il 2FA, sessione che ha superato il codice 2FA)
    if (!(await isAdminVerificato(authUser.id, sessionIdDaToken(userToken)))) {
      return res.status(403).json({ error: 'Non hai i permessi di amministratore (o manca la verifica 2FA).' });
    }

    // 3) Dati in ingresso
    // Esistono solo i tesserati (il livello si calcola da inizio e scadenza)
    const { tipo: tipoRichiesto, nome, cognome, sport, data_inizio, scadenza, is_direttivo } = req.body || {};
    if (tipoRichiesto && tipoRichiesto !== 'tesserato') {
      return res.status(400).json({ error: 'Si possono creare solo tesserati.' });
    }
    const tipo = 'tesserato';
    if (!nome || !cognome) {
      return res.status(400).json({ error: 'Nome e Cognome sono obbligatori.' });
    }
    if (!['tennis', 'padel', 'both'].includes(sport)) {
      return res.status(400).json({ error: 'Seleziona uno sport valido.' });
    }
    if (!data_inizio || !DATA_RE.test(data_inizio) || !scadenza || !DATA_RE.test(scadenza)) {
      return res.status(400).json({ error: 'Inizio e scadenza della tessera sono obbligatori (AAAA-MM-GG).' });
    }
    if (scadenza < data_inizio) {
      return res.status(400).json({ error: 'La scadenza non può essere prima dell\'inizio.' });
    }

    // 4) Payload
    const codice = await generaCodiceUnivoco(tipo);
    const base = {
      nome,
      cognome,
      codice,
      is_tennis_member: sport === 'tennis' || sport === 'both',
      is_padel_member: sport === 'padel' || sport === 'both',
      data_inizio,
      scadenza
    };
    const payload = { ...base, is_admin: false, is_direttivo: is_direttivo === true };
    const tabella = 'Tesserati';

    // 5) Inserimento con service role
    const insRes = await fetch(SUPABASE_URL + '/rest/v1/' + tabella, {
      method: 'POST',
      headers: {
        apikey: SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify(payload)
    });
    if (!insRes.ok) {
      const err = await insRes.json().catch(() => ({}));
      return res.status(500).json({ error: 'Errore creazione utente: ' + (err.message || insRes.statusText) });
    }
    const creato = await insRes.json();

    // Livello calcolato (solo informativo per la risposta)
    let livello = null;
    try {
      const lr = await fetch(SUPABASE_URL + '/rest/v1/rpc/livello_tessera', {
        method: 'POST',
        headers: { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_inizio: data_inizio, p_scadenza: scadenza })
      });
      if (lr.ok) livello = await lr.json();
    } catch (_) { /* non bloccante */ }

    return res.status(201).json({ success: true, codice, livello, utente: creato[0] || null });

  } catch (e) {
    return res.status(500).json({ error: 'Errore imprevisto: ' + e.message });
  }
};
