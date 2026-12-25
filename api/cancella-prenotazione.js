// ============================================================
// API Route Vercel — Cancella una prenotazione
// ============================================================
// POST -> { id }, con la propria sessione
// Può farlo chiunque giochi: chi ha prenotato e gli altri tesserati in campo.
// Gli ospiti sono solo un nome, senza un accesso. L'admin cancella quelle degli
// altri per un'altra strada: adminDeleteBooking in js/api.js.
// ============================================================

const { utenteDaRichiesta } = require('../lib/admin-check.js');
const { db } = require('../lib/db.js');

// La stessa regola di giocoIo in js/partite.js
const piatto = nome => nome.trim().replace(/\s+/g, ' ').toLowerCase();
const gioca = (t, p) => p.tesserato_id === t.id || (p.names || '').split(',').some(n => piatto(n) === piatto(t.nome + ' ' + t.cognome));

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metodo non consentito' });
  try {
    const u = await utenteDaRichiesta(req);
    if (!u.ok) return res.status(u.status).json({ error: u.error });

    const id = String((req.body || {}).id);
    if (!/^\d+$/.test(id)) return res.status(400).json({ error: 'Prenotazione non valida.' });

    // Il codice nella sessione lo scrive solo il server al login: non si può falsificare
    const { codice = '' } = u.authUser.app_metadata || {};
    const [[tesserato], [prenotazione]] = await Promise.all([
      db('Tesserati?select=id,nome,cognome,attivo&codice=eq.' + encodeURIComponent(codice)),
      db('Tennis?select=tesserato_id,names&id=eq.' + id)
    ]);
    if (!prenotazione) return res.status(404).json({ error: 'Questa prenotazione non c\'è più.' });
    if (!tesserato || tesserato.attivo === false || !gioca(tesserato, prenotazione)) {
      return res.status(403).json({ error: 'Può cancellarla solo chi gioca la partita.' });
    }

    await db('Tennis?id=eq.' + id, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    return res.status(200).json({ success: true });
  } catch (e) {
    console.error('Cancellazione —', e.message);
    return res.status(500).json({ error: 'Non riesco a cancellare la prenotazione. Riprova.' });
  }
};
