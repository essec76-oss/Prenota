// ============================================================
// API Route Vercel — Accende e spegne gli avvisi sul telefono
// ============================================================
// Solo admin e direttivo, con la propria sessione.
// GET  -> { chiave } pubblica, serve al telefono per iscriversi
// POST -> { azione: 'accendi', iscrizione, prova } | { azione: 'spegni', iscrizione }
//         prova: manda subito un avviso, così si vede che funziona
// ============================================================

const { utenteDaRichiesta, tesseratoDaAuthId } = require('../lib/admin-check.js');
const { db } = require('../lib/db.js');
const { chiavi, inviaA, togliDispositivo } = require('../lib/notifiche.js');

// Il server scrive a questo indirizzo: si accettano solo i servizi di notifica dei browser
const SERVIZI = /^https:\/\/([\w-]+\.)*(google\.com|googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;

module.exports = async function handler(req, res) {
  try {
    const u = await utenteDaRichiesta(req);
    if (!u.ok) return res.status(u.status).json({ error: u.error });
    const t = await tesseratoDaAuthId(u.authUser.id, 'id,is_admin,is_direttivo,attivo');
    if (!t || t.attivo === false || (!t.is_admin && !t.is_direttivo)) {
      return res.status(403).json({ error: 'Non hai i permessi.' });
    }

    if (req.method === 'GET') return res.status(200).json({ success: true, chiave: (await chiavi()).pubblica });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Metodo non consentito' });

    const { azione, iscrizione, prova } = req.body || {};
    const { endpoint, keys = {} } = iscrizione || {};
    if (typeof endpoint !== 'string' || !SERVIZI.test(endpoint)) {
      return res.status(400).json({ error: 'Questo browser non può ricevere gli avvisi.' });
    }

    if (azione === 'spegni') {
      await togliDispositivo(endpoint);
      return res.status(200).json({ success: true });
    }
    if (azione !== 'accendi' || !keys.p256dh || !keys.auth) {
      return res.status(400).json({ error: 'Parametri non validi.' });
    }

    const dispositivo = { endpoint, p256dh: String(keys.p256dh), auth: String(keys.auth) };
    if (prova && !(await inviaA(dispositivo, { tag: 'prova', titolo: 'Avvisi accesi', testo: 'Ti scrivo qui quando arriva una nuova richiesta.' }))) {
      return res.status(502).json({ error: 'L\'avviso di prova non è partito. Riprova tra poco.' });
    }
    await db('notifiche_dispositivi?on_conflict=endpoint', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ ...dispositivo, tesserato_id: t.id })
    });
    return res.status(200).json({ success: true });
  } catch (e) {
    console.error('Notifiche —', e.message);
    return res.status(500).json({ error: 'Avvisi non disponibili in questo momento. Riprova.' });
  }
};
