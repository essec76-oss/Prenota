// ============================================================
// API Route Vercel — Disattivazione 2FA
// ============================================================
// Riservato agli admin verificati (sessione che ha superato il
// codice 2FA) e serve comunque un codice 2FA valido.
// Vale SOLO per l'utente della sessione: userId/tipo del body
// sono ignorati.
// POST body: { code }
// Risposta: { success: true, message }
// ============================================================

const { createClient } = require('@supabase/supabase-js');
const { authenticator } = require('otplib');
const {
  verificaAdmin, tesseratoDaAuthId, limiteTentativi, azzeraTentativi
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
    const me = await tesseratoDaAuthId(admin.authUser.id, 'id,totp_secret,totp_enabled');
    if (!me) return res.status(404).json({ error: 'Utente non trovato' });
    if (!me.totp_enabled || !me.totp_secret) {
      return res.status(400).json({ error: 'Il 2FA non è attivo per questo utente.' });
    }

    // 3) Limite tentativi (stesso contatore del login 2FA)
    const chiave = '2fa:' + admin.authUser.id;
    if (!(await limiteTentativi(chiave, BUCKET_2FA, 5, 15))) {
      return res.status(429).json({ error: 'Troppi tentativi. Riprova tra 15 minuti.' });
    }

    // 4) Verifica codice TOTP
    if (!authenticator.check(String(code), me.totp_secret)) {
      return res.status(401).json({ error: 'Codice 2FA non valido' });
    }
    await azzeraTentativi(chiave, BUCKET_2FA);

    // 5) Disattiva 2FA e cancella segreto + backup codes
    const { error: updateErr } = await supabase
      .from('Tesserati')
      .update({
        totp_enabled: false,
        totp_secret: null,
        totp_backup_codes: null
      })
      .eq('id', me.id);

    if (updateErr) {
      console.error('Errore disattivazione 2FA:', updateErr);
      return res.status(500).json({ error: 'Errore disattivazione 2FA' });
    }

    return res.json({ success: true, message: '2FA disabilitato' });

  } catch (e) {
    console.error('❌ Errore disabilitazione 2FA:', e);
    return res.status(500).json({ error: 'Errore interno' });
  }
};
