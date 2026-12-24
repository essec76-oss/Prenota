// ============================================================
// Tabelle di Supabase, lette e scritte dal server
// ============================================================
// percorso: quello che segue /rest/v1/. Se la risposta non è buona lancia un errore.
// ============================================================

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function db(percorso, opzioni = {}) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/' + percorso, {
    ...opzioni,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: 'Bearer ' + SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
      ...opzioni.headers
    }
  });
  if (!r.ok) throw new Error(percorso.split('?')[0] + ': risposta ' + r.status);
  const testo = await r.text();
  return testo ? JSON.parse(testo) : null;
}

module.exports = { db };
