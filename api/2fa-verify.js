// ============================================================
// API Route Vercel — Verifica 2FA (attiva 2FA dopo setup)
// ============================================================
// Riservato agli admin verificati. Vale SOLO per l'utente della
// sessione: userId/tipo del body sono ignorati.
// Se il codice è giusto attiva il 2FA e registra la sessione
// corrente come verificata (così la modalità admin resta attiva).
// POST body: { code }
// Risposta: { authenticated: true, message }
// ============================================================

const { createClient } = require('@supabase/supabase-js');
const { authenticator } = require('otplib');
const {
  verificaAdmin, tesseratoDaAuthId, segnaSessioneVerificata,
  limiteTentativi, azzeraTentativi
} = require('../lib/admin-check.js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

authenticator.options = {
  window: 1,
  step: 30,
};

const BUCKET_2FA = -2;

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return res.status(500).json({ error: 'Configurazione server incompleta.' });
  }

  try {
    // 1) Admin verificato
    const admin = await verificaAdmin(req);
    if (!admin.ok) {
      return res.status(admin.status).json({ error: admin.error });
    }

    const { code } = req.body || {};
    if (!code) {
      return res.status(400).json({ error: 'Codice obbligatorio' });
    }

    // 2) Segreto TOTP dell'utente della sessione
    const me = await tesseratoDaAuthId(admin.authUser.id, 'id,totp_secret');
    if (!me || !me.totp_secret) {
      return res.status(400).json({ error: 'Segreto TOTP non trovato: rifai la configurazione.' });
    }

    // 3) Limite tentativi (stesso contatore del login 2FA)
    const chiave = '2fa:' + admin.authUser.id;
    if (!(await limiteTentativi(chiave, BUCKET_2FA, 5, 15))) {
      return res.status(429).json({ error: 'Troppi tentativi. Riprova tra 15 minuti.' });
    }

    // 4) Verifica codice
    if (!authenticator.check(String(code), me.totp_secret)) {
      return res.status(401).json({ error: 'Codice 2FA non valido' });
    }
    await azzeraTentativi(chiave, BUCKET_2FA);

    // 5) Attiva 2FA e registra la sessione corrente come verificata
    const { error: updateError } = await supabase
      .from('Tesserati')
      .update({ totp_enabled: true })
      .eq('id', me.id);

    if (updateError) {
      console.error('Errore attivazione 2FA:', updateError);
      return res.status(500).json({ error: 'Verifica riuscita ma attivazione fallita' });
    }
    await segnaSessioneVerificata(admin.authUser.id, admin.sessionId);

    return res.status(200).json({
      authenticated: true,
      message: 'Codice 2FA valido'
    });

  } catch (err) {
    console.error('Errore in /api/2fa-verify:', err);
    return res.status(500).json({ error: 'Errore interno del server' });
  }
};
