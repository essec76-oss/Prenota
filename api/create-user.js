// ============================================================
// API Route Vercel — Creazione di tesserati (solo admin)
// ============================================================
// Verifica che chi chiama sia un admin; codice e inserimento in lib/tessere.js.
// Il direttivo crea le tessere partendo da una richiesta: api/richieste.js.
// ============================================================

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const { isAdminVerificato, sessionIdDaToken } = require('../lib/admin-check.js');
const { erroreTessera, creaTesserato } = require('../lib/tessere.js');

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
    const dati = req.body || {};
    if (dati.tipo && dati.tipo !== 'tesserato') {
      return res.status(400).json({ error: 'Si possono creare solo tesserati.' });
    }
    const errore = erroreTessera(dati);
    if (errore) return res.status(400).json({ error: errore });

    return res.status(201).json({ success: true, ...(await creaTesserato(dati)) });

  } catch (e) {
    return res.status(500).json({ error: 'Errore imprevisto: ' + e.message });
  }
};
