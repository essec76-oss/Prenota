// ============================================================
// API Route Vercel — Setup 2FA (genera segreto + QR + backup codes)
// ============================================================
// Riservato agli admin verificati. Se il 2FA è già attivo risponde
// di no: prima va disattivato con un codice valido (2fa-disable),
// altrimenti basterebbe una sessione lasciata aperta per spegnerlo.
// Vale SOLO per l'utente della sessione: userId/tipo del body
// sono ignorati.
// Risposta: { success, qrCode, secret, backupCodes, otpauthUrl }
// ============================================================

const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { verificaAdmin, tesseratoDaAuthId } = require('../lib/admin-check.js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

function generateBase32Secret(length = 32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = crypto.randomBytes(length);
  let secret = '';
  for (let i = 0; i < length; i++) {
    secret += alphabet[bytes[i] % 32];
  }
  return secret;
}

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

    // 2) L'utente è quello della sessione
    const me = await tesseratoDaAuthId(admin.authUser.id, 'id,totp_enabled');
    if (!me) return res.status(404).json({ error: 'Utente non trovato' });
    if (me.totp_enabled) {
      return res.status(409).json({ error: 'La verifica è già attiva. Per rifare il collegamento prima disattivala con un codice valido.' });
    }

    // 3) Genera segreto + QR + backup codes
    const secret = generateBase32Secret();
    const otpauthUrl = `otpauth://totp/TennisClubNulvi:admin-${me.id}?secret=${secret}&issuer=TennisClubNulvi&algorithm=SHA1&digits=6&period=30`;
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

    const backupCodes = Array.from({ length: 5 }, () =>
      crypto.randomBytes(4).toString('hex').toUpperCase()
    );

    // 4) Salva nel DB (totp_enabled resta false finché non verifica)
    const { error: updateErr } = await supabase
      .from('Tesserati')
      .update({
        totp_secret: secret,
        totp_backup_codes: backupCodes.join(','),
        totp_enabled: false
      })
      .eq('id', me.id);

    if (updateErr) {
      console.error('❌ Errore salvataggio 2FA setup:', updateErr);
      return res.status(500).json({ error: 'Errore salvataggio 2FA' });
    }

    return res.json({
      success: true,
      qrCode: qrCodeDataUrl,
      secret: secret,
      backupCodes: backupCodes,
      otpauthUrl: otpauthUrl
    });

  } catch (e) {
    console.error('❌ Errore 2FA setup:', e);
    return res.status(500).json({ error: 'Errore interno' });
  }
};
