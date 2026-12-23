// ============================================================
// API Route Vercel — Lettura automatica contro la pausa del database
// ============================================================
// Il piano gratuito di Supabase mette in pausa il progetto dopo una
// settimana con poche richieste. Vercel chiama questo indirizzo ogni
// 6 ore (vedi "schedules" in vercel.json) e qui si leggono le
// prenotazioni di oggi, come fa chi apre il calendario pubblico.
// Usa la chiave pubblica e non restituisce dati: non serve un segreto.
// ============================================================

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_hEooIlJGPblzlaUbdO_ssA_wKEz6I-B';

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
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('Lettura automatica fallita —', e.message);
    return res.status(502).json({ ok: false, error: 'Database non raggiungibile' });
  }
};
