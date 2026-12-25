// ============================================================
// API Route Vercel — Lavori automatici
// ============================================================
// Vercel chiama questo indirizzo ogni 6 ore (vedi "schedules" in
// vercel.json). Non restituisce dati: non serve un segreto.
//
// 1. Lettura contro la pausa del database: il piano gratuito di
//    Supabase mette in pausa il progetto dopo una settimana con poche
//    richieste. Si leggono le prenotazioni di oggi con la chiave
//    pubblica, come fa chi apre il calendario.
// 2. Richieste di contatto chiuse da più di 30 giorni: si cancellano,
//    perché contengono nome, telefono e messaggio. Quelle ancora da
//    lavorare non si toccano.
// 3. Prenotazioni passate da più di 7 giorni: si cancellano, così non
//    restano i nomi di chi ha giocato. Nell'app non si vedono già più.
//    Lo stesso per gli avvisi di cancellazione che nessuno ha letto.
// ============================================================

const { db } = require('../lib/db.js');

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_hEooIlJGPblzlaUbdO_ssA_wKEz6I-B';
const GIORNI_RICHIESTE_CHIUSE = 30; // scritto anche in js/config.js, per i testi dell'app
const GIORNI_PRENOTAZIONI_PASSATE = 7;

async function cancellaRichiesteChiuse() {
  const chiave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const limite = new Date(Date.now() - GIORNI_RICHIESTE_CHIUSE * 24 * 3600 * 1000).toISOString();
  const r = await fetch(
    SUPABASE_URL + '/rest/v1/richieste_direttivo?stato=in.(lavorata,respinta,archiviata)&gestita_il=lt.' + limite,
    { method: 'DELETE', headers: { apikey: chiave, Authorization: 'Bearer ' + chiave, Prefer: 'return=minimal' } }
  );
  if (!r.ok) throw new Error('richieste chiuse: risposta ' + r.status);
}

// oggi: '2026-12-30', scritto come le date delle prenotazioni
async function cancellaPrenotazioniPassate(oggi) {
  const limite = new Date(Date.parse(oggi) - GIORNI_PRENOTAZIONI_PASSATE * 24 * 3600 * 1000).toISOString().slice(0, 10);
  for (const tabella of ['Tennis', 'avvisi_cancellazione']) {
    await db(tabella + '?date=lt.' + limite, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Metodo non consentito' });
  }

  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  try {
    for (const campo of ['tennis', 'padel']) {
      const r = await fetch(
        SUPABASE_URL + '/rest/v1/Tennis?select=id&field=eq.' + campo + '&date=eq.' + oggi,
        { headers: { apikey: SUPABASE_KEY } }
      );
      if (!r.ok) throw new Error(campo + ': risposta ' + r.status);
    }
    // Le anteprime usano lo stesso database: lì non si cancella nulla
    if (process.env.VERCEL_ENV !== 'preview') {
      await cancellaRichiesteChiuse();
      await cancellaPrenotazioniPassate(oggi);
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('Lavoro automatico fallito —', e.message);
    return res.status(502).json({ ok: false, error: 'Database non raggiungibile' });
  }
};
