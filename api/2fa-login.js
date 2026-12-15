// ============================================================
// API Route Vercel — Verifica 2FA admin (attiva la modalità admin)
// ============================================================
// Richiede la sessione dell'utente (Bearer token da app-login):
// l'utente è quello della sessione, MAI quello indicato nel body.
// Limite: 5 tentativi ogni 15 minuti per utente.
// Se il codice (TOTP o backup code) è giusto, la sessione viene
// registrata in admin_2fa_sessioni: da lì il server la tratta
// come "admin verificato" (is_admin_verificato / is_admin_caller).
// POST body: { code }
// Risposta: { success, authenticated?, requires2fa?, warning? }
// ============================================================

const { createClient } = require('@supabase/supabase-js');
const { authenticator } = require('otplib');
const {
  utenteDaRichiesta, tesseratoDaAuthId, segnaSessioneVerificata,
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
const MAX_TENTATIVI = 5;
const FINESTRA_MINUTI = 15;

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return res.status(500).json({ error: 'Configurazione server incompleta.' });
  }

  try {
    // 1) Chi chiama (dalla sessione)
    const u = await utenteDaRichiesta(req);
    if (!u.ok) return res.status(u.status).json({ error: u.error });
    if (!u.sessionId) return res.status(401).json({ error: 'Sessione non valida. Rifai il login.' });

    const { code } = req.body || {};
    if (!code) return res.status(400).json({ error: 'Codice obbligatorio' });

    const user = await tesseratoDaAuthId(u.authUser.id, 'id,is_admin,attivo,totp_secret,totp_enabled,totp_backup_codes');
    if (!user || user.is_admin !== true || user.attivo === false) {
      return res.status(403).json({ error: 'Non hai i permessi di amministratore.' });
    }
    if (!user.totp_enabled || !user.totp_secret) {
      return res.json({ success: true, requires2fa: false });
    }

    // 2) Limite tentativi per utente
    const chiave = '2fa:' + u.authUser.id;
    const consentito = await limiteTentativi(chiave, BUCKET_2FA, MAX_TENTATIVI, FINESTRA_MINUTI);
    if (!consentito) {
      return res.status(429).json({ error: `Troppi tentativi. Riprova tra ${FINESTRA_MINUTI} minuti.` });
    }

    // 3) Verifica TOTP, poi eventuale backup code
    let warning = null;
    let valido = authenticator.check(String(code), user.totp_secret);

    if (!valido) {
      const backupCodes = (user.totp_backup_codes || '')
        .split(',')
        .map(c => c.trim())
        .filter(Boolean);
      const backupIndex = backupCodes.indexOf(String(code).toUpperCase());
      if (backupIndex !== -1) {
        backupCodes.splice(backupIndex, 1);
        await supabase
          .from('Tesserati')
          .update({ totp_backup_codes: backupCodes.join(',') })
          .eq('id', user.id);
        valido = true;
        warning = 'Hai usato un backup code. Rimangono ' + backupCodes.length + ' codici.';
      }
    }

    if (!valido) {
      return res.status(401).json({ error: 'Codice 2FA non valido' });
    }

    // 4) Sessione verificata
    await azzeraTentativi(chiave, BUCKET_2FA);
    const ok = await segnaSessioneVerificata(u.authUser.id, u.sessionId);
    if (!ok) return res.status(500).json({ error: 'Verifica riuscita ma sessione non registrata. Riprova.' });

    return res.json({ success: true, authenticated: true, ...(warning ? { warning } : {}) });

  } catch (e) {
    console.error('❌ Errore login 2FA:', e);
    return res.status(500).json({ error: 'Errore interno' });
  }
};
