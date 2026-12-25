// ============================================================
// API Route Vercel — Tesserati: creazione, elenco e rinnovo
// ============================================================
// POST -> { nome, cognome, telefono, sport, data_inizio, scadenza } crea la tessera
//         { azione: 'rinnova', id, data_inizio, scadenza } la rinnova
// GET  -> elenco senza codici né PIN
// L'admin crea chi vuole, anche nel direttivo. Il direttivo crea solo tesserati
// normali, mai un doppione, e a ogni tessera l'admin riceve un avviso con il nome
// di chi è stato. Modifiche, permessi, PIN ed eliminazione sono solo dell'admin:
// api/update-user.js e, per l'elenco completo, get_admin_tesserati nel database.
// ============================================================

const { waitUntil } = require('@vercel/functions');
const { utenteDaRichiesta, isAdminVerificato, tesseratoDaAuthId } = require('../lib/admin-check.js');
const { avvisa } = require('../lib/notifiche.js');
const { erroreDate, erroreTessera, creaTesserato, siRinnova, rinnovaTesserato, giaTesserato, DOPPIONE, elencoTesserati, nomeDi } = require('../lib/tessere.js');
const { db } = require('../lib/db.js');
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Chi è del direttivo e può ancora entrare. Un admin no: per lui vale solo la verifica in due passaggi
async function delDirettivo(authId) {
  const t = await tesseratoDaAuthId(authId, 'id,nome,cognome,is_admin,is_direttivo,attivo,scadenza');
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  return t && t.is_direttivo === true && t.is_admin !== true && t.attivo !== false && (!t.scadenza || t.scadenza >= oggi) ? t : null;
}

// Parte dopo la risposta: chi ha creato la tessera vede subito il codice
function avvisaAdmin(titolo, testo) {
  waitUntil(avvisa({ tag: 'tessera-' + Date.now(), titolo, testo }, 'admin').catch(e => console.error('Avviso non partito —', e.message)));
}

module.exports = async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).json({ error: 'Metodo non consentito' });
  }
  if (!SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Configurazione server incompleta (manca SUPABASE_SERVICE_ROLE_KEY)' });
  }

  try {
    // 1) Chi chiama?
    const u = await utenteDaRichiesta(req);
    if (!u.ok) return res.status(u.status).json({ error: u.error });

    // 2) È un admin, o una persona del direttivo?
    // (admin attivo e, se ha il 2FA, sessione che ha superato il codice 2FA)
    const admin = await isAdminVerificato(u.authUser.id, u.sessionId);
    const chi = admin ? null : await delDirettivo(u.authUser.id);
    if (!admin && !chi) {
      return res.status(403).json({ error: 'Non hai i permessi di amministratore (o manca la verifica 2FA).' });
    }

    if (req.method === 'GET') return res.status(200).json({ success: true, tesserati: await elencoTesserati() });

    // 3) Dati in ingresso
    // Esistono solo i tesserati (il livello si calcola da inizio e scadenza)
    const dati = req.body || {};
    if (dati.azione === 'rinnova') return await rinnova(res, dati, chi);
    if (dati.tipo && dati.tipo !== 'tesserato') {
      return res.status(400).json({ error: 'Si possono creare solo tesserati.' });
    }
    const errore = erroreTessera(dati);
    if (errore) return res.status(400).json({ error: errore });

    if (admin) return res.status(201).json({ success: true, ...(await creaTesserato(dati)) });

    if (await giaTesserato(dati.nome, dati.cognome)) return res.status(409).json({ error: DOPPIONE });
    const creato = await creaTesserato({ ...dati, is_direttivo: false });
    avvisaAdmin('Nuova tessera', nomeDi(chi) + ' ha creato la tessera di ' + nomeDi(dati) + '.');
    return res.status(201).json({ success: true, ...creato });

  } catch (e) {
    return res.status(500).json({ error: 'Errore imprevisto: ' + e.message });
  }
};

// chi: la persona del direttivo che rinnova, null se è l'admin
async function rinnova(res, { id, data_inizio, scadenza }, chi) {
  const errore = erroreDate(data_inizio, scadenza);
  if (errore) return res.status(400).json({ error: errore });
  const [t] = /^\d+$/.test(id) ? await db('Tesserati?select=id,nome,cognome,attivo,scadenza&id=eq.' + id) : [];
  if (!siRinnova(t, scadenza)) {
    return res.status(409).json({ error: 'Questa tessera non si può rinnovare: riapri l\'elenco e controlla.' });
  }
  await rinnovaTesserato(t.id, data_inizio, scadenza);
  if (chi) {
    avvisaAdmin('Tessera rinnovata', nomeDi(chi) + ' ha rinnovato la ' + (t.id === chi.id ? 'propria tessera' : 'tessera di ' + nomeDi(t))
      + ' fino al ' + scadenza.split('-').reverse().join('/') + '.');
  }
  return res.status(200).json({ success: true });
}
