// ============================================================
// API Route Vercel — Cancella una prenotazione e lo fa sapere a chi gioca
// ============================================================
// POST -> { id } la cancella; { letti: [id, …] } toglie gli avvisi già letti
// GET  -> le prenotazioni in cui gioco, cancellate da un altro e non ancora lette
// Tutto con la propria sessione. Può cancellare chiunque giochi, cioè chi ha
// prenotato e gli altri tesserati in campo, oppure l'admin verificato. Gli ospiti
// sono solo un nome, senza un accesso.
// Gli altri tesserati in campo trovano l'avviso a tutta pagina appena entrano
// nell'app (js/cancellate.js): resta in avvisi_cancellazione finché non lo leggono.
// ============================================================

const { utenteDaRichiesta, isAdminVerificato } = require('../lib/admin-check.js');
const { nomeDi } = require('../lib/tessere.js');
const { db } = require('../lib/db.js');

const DATI = 'field,date,time,names,modalita,prenotato_da';

// La stessa regola di giocoIo in js/partite.js
const piatto = nome => nome.trim().replace(/\s+/g, ' ').toLowerCase();
const gioca = (t, p) => p.tesserato_id === t.id || (p.names || '').split(',').some(n => piatto(n) === piatto(nomeDi(t)));

async function avvisaGliAltri(p, chi, daAdmin) {
  const soci = await db('Tesserati?select=id,nome,cognome&attivo=not.is.false');
  const cancellata_da = nomeDi(chi) + (daAdmin ? ' (amministratore)' : '');
  const avvisi = soci.filter(t => t.id !== chi.id && gioca(t, p)).map(t => ({ ...p, tesserato_id: t.id, cancellata_da }));
  if (avvisi.length) await db('avvisi_cancellazione', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(avvisi) });
}

module.exports = async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Metodo non consentito' });
  try {
    const u = await utenteDaRichiesta(req);
    if (!u.ok) return res.status(u.status).json({ error: u.error });

    // Il codice nella sessione lo scrive solo il server al login: non si può falsificare
    const { codice = '' } = u.authUser.app_metadata || {};
    const [io] = await db('Tesserati?select=id,nome,cognome,attivo&codice=eq.' + encodeURIComponent(codice));
    if (!io || io.attivo === false) return res.status(403).json({ error: 'Non hai i permessi.' });
    const miei = 'avvisi_cancellazione?tesserato_id=eq.' + io.id;

    if (req.method === 'GET') {
      return res.status(200).json({ success: true, cancellate: await db(miei + '&select=id,creato_il,cancellata_da,' + DATI + '&order=date,time') });
    }

    const { id, letti } = req.body || {};
    if (letti !== undefined) {
      if (!Array.isArray(letti) || !letti.length || !letti.every(Number.isInteger)) return res.status(400).json({ error: 'Avvisi non validi.' });
      await db(miei + '&id=in.(' + letti + ')', { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return res.status(200).json({ success: true });
    }

    if (!/^\d+$/.test(String(id))) return res.status(400).json({ error: 'Prenotazione non valida.' });
    const questa = 'Tennis?select=tesserato_id,' + DATI + '&id=eq.' + id;
    const [prenotazione] = await db(questa);
    if (!prenotazione) return res.status(404).json({ error: 'Questa prenotazione non c\'è più.' });
    const gioco = gioca(io, prenotazione);
    if (!gioco && !(await isAdminVerificato(u.authUser.id, u.sessionId))) {
      return res.status(403).json({ error: 'Può cancellarla solo chi gioca la partita.' });
    }

    // Se due la cancellano insieme vale il primo: così l'avviso parte una volta sola
    const tolte = await db(questa, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
    if (!tolte.length) return res.status(404).json({ error: 'Questa prenotazione non c\'è più.' });

    // A questo punto è cancellata: se l'avviso non si salva, chi ha cancellato deve saperlo
    let avvisati = true;
    try {
      await avvisaGliAltri(prenotazione, io, !gioco);
    } catch (e) {
      console.error('Avviso di cancellazione non salvato —', e.message);
      avvisati = false;
    }
    return res.status(200).json({ success: true, avvisati });
  } catch (e) {
    console.error('Cancellazione —', e.message);
    return res.status(500).json({ error: 'Non riesco a cancellare la prenotazione. Riprova.' });
  }
};
