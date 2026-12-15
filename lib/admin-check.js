// ============================================================
// Controllo admin lato server, condiviso dagli endpoint /api
// ============================================================
// "Admin verificato" = tesserato admin attivo e, se ha il 2FA
// attivo, sessione che ha superato il codice 2FA (tabella
// admin_2fa_sessioni, scritta solo da /api/2fa-login e /api/2fa-verify).
// La decisione la prende la funzione SQL is_admin_verificato.
// ============================================================

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const SR_HEADERS = () => ({
  apikey: SERVICE_ROLE_KEY,
  Authorization: 'Bearer ' + SERVICE_ROLE_KEY,
  'Content-Type': 'application/json'
});

// session_id dal token (il token va prima validato con /auth/v1/user)
function sessionIdDaToken(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return payload.session_id || null;
  } catch (_) {
    return null;
  }
}

// Utente della sessione: { ok, status, error, authUser, token, sessionId }
async function utenteDaRichiesta(req) {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return { ok: false, status: 401, error: 'Devi essere autenticato.' };

  const userRes = await fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + token }
  });
  if (!userRes.ok) return { ok: false, status: 401, error: 'Sessione non valida. Rifai il login.' };

  const authUser = await userRes.json();
  return { ok: true, authUser, token, sessionId: sessionIdDaToken(token) };
}

async function isAdminVerificato(authId, sessionId) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/is_admin_verificato', {
    method: 'POST',
    headers: SR_HEADERS(),
    body: JSON.stringify({ p_auth_id: authId, p_session_id: sessionId })
  });
  if (!r.ok) return false;
  return (await r.json()) === true;
}

// Verifica completa: { ok, status, error, authUser, sessionId }
async function verificaAdmin(req) {
  const u = await utenteDaRichiesta(req);
  if (!u.ok) return u;
  if (!(await isAdminVerificato(u.authUser.id, u.sessionId))) {
    return { ok: false, status: 403, error: 'Non hai i permessi di amministratore (o manca la verifica 2FA).' };
  }
  return { ok: true, authUser: u.authUser, sessionId: u.sessionId };
}

// Riga del tesserato collegato alla sessione
async function tesseratoDaAuthId(authId, colonne) {
  const r = await fetch(
    SUPABASE_URL + '/rest/v1/Tesserati?select=' + colonne + '&auth_id=eq.' + encodeURIComponent(authId),
    { headers: SR_HEADERS() }
  );
  if (!r.ok) return null;
  const rows = await r.json();
  return rows.length ? rows[0] : null;
}

// Segna la sessione come "2FA superato"
async function segnaSessioneVerificata(authId, sessionId) {
  if (!sessionId) return false;
  const r = await fetch(SUPABASE_URL + '/rest/v1/admin_2fa_sessioni?on_conflict=session_id', {
    method: 'POST',
    headers: { ...SR_HEADERS(), Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      session_id: sessionId,
      auth_id: authId,
      verificata_il: new Date().toISOString(),
      scade_il: new Date(Date.now() + 12 * 3600 * 1000).toISOString()
    })
  });
  return r.ok;
}

// Limite tentativi (riusa check_rate_limit / reset_rate_limit)
async function limiteTentativi(chiave, bucket, max, minuti) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/check_rate_limit', {
    method: 'POST',
    headers: SR_HEADERS(),
    body: JSON.stringify({ p_ip: chiave, p_booking_id: bucket, p_max_attempts: max, p_window_minutes: minuti })
  });
  if (!r.ok) throw new Error('rate limit non disponibile');
  return (await r.json()) !== false;
}

async function azzeraTentativi(chiave, bucket) {
  await fetch(SUPABASE_URL + '/rest/v1/rpc/reset_rate_limit', {
    method: 'POST',
    headers: SR_HEADERS(),
    body: JSON.stringify({ p_ip: chiave, p_booking_id: bucket })
  });
}

module.exports = {
  sessionIdDaToken,
  utenteDaRichiesta,
  isAdminVerificato,
  verificaAdmin,
  tesseratoDaAuthId,
  segnaSessioneVerificata,
  limiteTentativi,
  azzeraTentativi
};
