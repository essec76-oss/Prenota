// ============================================================
// API Route Vercel — Tesserati: creazione, elenco, rinnovo, pagamenti e prove
// ============================================================
// POST -> { nome, cognome, telefono, sport, data_inizio, scadenza, pagato_a } crea la tessera
//         prova: true al posto di pagato_a la dà gratis, con le regole di lib/prove.js
//         { azione: 'allunga', id, scadenza } allunga una prova
//         { azione: 'rinnova', id, data_inizio, scadenza, pagato_a } la rinnova, o fa la tessera a chi è in prova
//         { azione: 'pagato', id, pagato_a } segna il pagamento che mancava
//         solo admin, per rimediare a uno sbaglio, con l'id del pagamento:
//         { azione: 'annulla-pagamento', id } | { azione: 'togli-rinnovo', id }
//         pagato_a è l'id di chi ha preso i soldi, null se è da pagare
// GET  -> pagamenti, prove, a chi si può pagare e, per il direttivo, elenco senza codici né PIN
// L'admin crea chi vuole, anche nel direttivo. Il direttivo crea solo tesserati
// normali, mai un doppione, e a ogni tessera, prova, rinnovo o pagamento l'admin riceve un avviso
// con il nome di chi è stato. Modifiche, permessi, PIN ed eliminazione sono solo dell'admin:
// api/update-user.js e, per l'elenco completo, get_admin_tesserati nel database.
// ============================================================

const { utenteDaRichiesta, isAdminVerificato, tesseratoDaAuthId } = require('../lib/admin-check.js');
const { avvisaAdmin } = require('../lib/notifiche.js');
const { direttivoAttivo, leggiPagamento, comePagata, elencoPagamenti, segnaPagato, togliRinnovo, annullaPagamento, avvisaPagamento } = require('../lib/pagamenti.js');
const { leggiProva, inProva, elencoProve, allungaProva, avvisaProva, avvisaAllungata } = require('../lib/prove.js');
const { erroreDate, erroreTessera, creaTesserato, siRinnova, rinnovaTesserato, giaTesserato, DOPPIONE, elencoTesserati, nomeDi } = require('../lib/tessere.js');
const { db } = require('../lib/db.js');
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Chi è del direttivo e può ancora entrare. Un admin no: per lui vale solo la verifica in due passaggi
async function delDirettivo(authId) {
  const t = await tesseratoDaAuthId(authId, 'id,nome,cognome,is_admin,is_direttivo,attivo,scadenza');
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  return t && t.is_direttivo === true && t.is_admin !== true && t.attivo !== false && (!t.scadenza || t.scadenza >= oggi) ? t : null;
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
    const chi = admin ? await tesseratoDaAuthId(u.authUser.id, 'id,nome,cognome') : await delDirettivo(u.authUser.id);
    if (!chi) {
      return res.status(403).json({ error: 'Non hai i permessi di amministratore (o manca la verifica 2FA).' });
    }

    if (req.method === 'GET') {
      const [tesserati, pagamenti, prove, incassano] = await Promise.all([admin ? null : elencoTesserati(), elencoPagamenti(), elencoProve(), direttivoAttivo()]);
      return res.status(200).json({ success: true, tesserati, pagamenti, prove, incassano });
    }

    // 3) Dati in ingresso
    // Esistono solo i tesserati (il livello si calcola da inizio e scadenza)
    const dati = req.body || {};
    if (dati.azione === 'annulla-pagamento' || dati.azione === 'togli-rinnovo') return await rimedia(res, dati, admin);
    if (dati.azione === 'allunga') return await allunga(res, dati, chi, admin);
    const { errore: senzaPagamento, pagamento, prova } = !dati.azione && dati.prova === true ? leggiProva(dati, chi, admin) : await leggiPagamento(dati.pagato_a, chi);
    if (senzaPagamento) return res.status(400).json({ error: senzaPagamento });
    if (dati.azione === 'rinnova') return await rinnova(res, dati, chi, admin, pagamento);
    if (dati.azione === 'pagato') return await pagato(res, dati, chi, admin, pagamento);
    if (dati.tipo && dati.tipo !== 'tesserato') {
      return res.status(400).json({ error: 'Si possono creare solo tesserati.' });
    }
    const errore = erroreTessera(dati);
    if (errore) return res.status(400).json({ error: errore });

    if (admin) return res.status(201).json({ success: true, ...(await creaTesserato(dati, { pagamento, prova })) });

    if (await giaTesserato(dati.nome, dati.cognome)) return res.status(409).json({ error: DOPPIONE });
    const creato = await creaTesserato({ ...dati, is_direttivo: false }, { pagamento, prova });
    if (prova) avvisaProva(chi, dati, dati.scadenza);
    else avvisaAdmin('Nuova tessera', nomeDi(chi) + ' ha creato la tessera di ' + nomeDi(dati) + comePagata(pagamento) + '.');
    return res.status(201).json({ success: true, ...creato });

  } catch (e) {
    return res.status(500).json({ error: 'Errore imprevisto: ' + e.message });
  }
};

async function rinnova(res, { id, data_inizio, scadenza }, chi, admin, pagamento) {
  const errore = erroreDate(data_inizio, scadenza);
  if (errore) return res.status(400).json({ error: errore });
  const [t] = /^\d+$/.test(id) ? await db('Tesserati?select=id,nome,cognome,attivo,scadenza&id=eq.' + id) : [];
  if (!await siRinnova(t, scadenza)) {
    return res.status(409).json({ error: 'Questa tessera non si può rinnovare: riapri l\'elenco e controlla.' });
  }
  const dopoProva = await inProva(t.id);
  await rinnovaTesserato(t.id, data_inizio, scadenza, pagamento);
  if (!admin) {
    avvisaAdmin(dopoProva ? 'Nuova tessera' : 'Tessera rinnovata', nomeDi(chi)
      + (dopoProva ? ' ha fatto la tessera a ' + nomeDi(t) + ', dopo la prova,' : ' ha rinnovato la ' + (t.id === chi.id ? 'propria tessera' : 'tessera di ' + nomeDi(t)))
      + ' fino al ' + scadenza.split('-').reverse().join('/') + comePagata(pagamento) + '.');
  }
  return res.status(200).json({ success: true });
}

async function allunga(res, { id, scadenza }, chi, admin) {
  const errore = erroreDate(scadenza, scadenza);
  if (errore) return res.status(400).json({ error: errore });
  const [t] = /^\d+$/.test(id) ? await db('Tesserati?select=id,nome,cognome,attivo,scadenza&id=eq.' + id) : [];
  const no = await allungaProva(t, scadenza, chi, admin);
  if (no) return res.status(409).json({ error: no });
  if (!admin) avvisaAllungata(chi, t, scadenza);
  return res.status(200).json({ success: true });
}

async function pagato(res, { id }, chi, admin, pagamento) {
  if (!pagamento.pagato_a) return res.status(400).json({ error: 'Scegli a chi ha pagato.' });
  const [t] = /^\d+$/.test(id) ? await db('Tesserati?select=id,nome,cognome&id=eq.' + id) : [];
  if (!t || !await segnaPagato(t.id, pagamento)) {
    return res.status(409).json({ error: 'Qui non c\'è più niente da pagare: forse l\'ha già segnato un altro.' });
  }
  if (!admin) avvisaPagamento(chi, t, pagamento);
  return res.status(200).json({ success: true });
}

async function rimedia(res, { id, azione }, admin) {
  if (!admin) return res.status(403).json({ error: 'Un pagamento lo può annullare solo l\'admin.' });
  const [p] = /^\d+$/.test(id) ? await db('pagamenti?select=tesserato_id&id=eq.' + id) : [];
  if (!p || !await (azione === 'togli-rinnovo' ? togliRinnovo : annullaPagamento)(id)) {
    return res.status(409).json({ error: 'Intanto è cambiato qualcosa: controlla di nuovo.' });
  }
  // Senza quel pagamento può essere tornato in prova: e chi è in prova non sta nel direttivo
  if (await inProva(p.tesserato_id)) {
    await db('Tesserati?is_direttivo=is.true&id=eq.' + p.tesserato_id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ is_direttivo: false }) });
  }
  return res.status(200).json({ success: true });
}
