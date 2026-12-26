// ============================================================
// API Route Vercel — Modifica o eliminazione di tesserati (solo admin)
// ============================================================
// azione: 'update' (default) oppure 'delete'.
// In modifica si possono cambiare anche inizio e scadenza della
// tessera: il livello (Light…Gold) si ricalcola da queste date.
// Telefono e permessi (is_direttivo, attivo) cambiano solo se arrivano;
// il telefono vuoto si toglie. I rinnovi passano da api/create-user.js, col pagamento.
// is_admin si cambia solo da Supabase.
// ============================================================

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const { isAdminVerificato, sessionIdDaToken } = require('../lib/admin-check.js');
const { leggiTelefono } = require('../lib/telefono.js');
const { daPagare } = require('../lib/tessere.js');
const { inProva } = require('../lib/prove.js');
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metodo non consentito' });
  }
  if (!SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Configurazione server incompleta (manca SUPABASE_SERVICE_ROLE_KEY)' });
  }

  try {
    // 1) Chi chiama?
    const authHeader = req.headers['authorization'] || '';
    const userToken = authHeader.replace(/^Bearer\s+/i, '');
    if (!userToken) {
      return res.status(401).json({ error: 'Devi essere autenticato per modificare un utente.' });
    }
    const userRes = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + userToken }
    });
    if (!userRes.ok) {
      return res.status(401).json({ error: 'Sessione non valida. Rifai il login.' });
    }
    const authUser = await userRes.json();

    // 2) È un admin?
    // (admin attivo e, se ha il 2FA, sessione che ha superato il codice 2FA)
    if (!(await isAdminVerificato(authUser.id, sessionIdDaToken(userToken)))) {
      return res.status(403).json({ error: 'Non hai i permessi di amministratore (o manca la verifica 2FA).' });
    }

    // 3) Dati in ingresso
    // Esistono solo i tesserati
    const { azione, id, tipo, nome, cognome, telefono, sport, data_inizio, scadenza, is_direttivo, attivo } = req.body || {};
    if (!id) {
      return res.status(400).json({ error: 'Dati mancanti: id obbligatorio.' });
    }
    if (tipo && tipo !== 'tesserato') {
      return res.status(400).json({ error: 'Tipo non valido: esistono solo tesserati.' });
    }
    const tabella = 'Tesserati';
    const filtro = '?id=eq.' + encodeURIComponent(id);
    const headers = {
      apikey: SERVICE_ROLE_KEY,
      Authorization: 'Bearer ' + SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    };

    // 4a) ELIMINAZIONE
    if (azione === 'delete') {
      const delRes = await fetch(SUPABASE_URL + '/rest/v1/' + tabella + filtro, { method: 'DELETE', headers });
      if (!delRes.ok) {
        const err = await delRes.json().catch(() => ({}));
        if (err.code === '23503') {
          return res.status(409).json({ error: 'Impossibile eliminare: l\'utente ha prenotazioni collegate.' });
        }
        return res.status(500).json({ error: 'Errore eliminazione: ' + (err.message || delRes.statusText) });
      }
      const rimossi = await delRes.json();
      if (!rimossi.length) {
        return res.status(404).json({ error: 'Utente non trovato.' });
      }
      return res.status(200).json({ success: true });
    }

    // 4b) MODIFICA
    if (!nome || !cognome) {
      return res.status(400).json({ error: 'Nome e Cognome sono obbligatori.' });
    }
    if (!['tennis', 'padel', 'both'].includes(sport)) {
      return res.status(400).json({ error: 'Seleziona uno sport valido.' });
    }
    if (scadenza && !DATA_RE.test(scadenza)) {
      return res.status(400).json({ error: 'Formato scadenza non valido (AAAA-MM-GG).' });
    }
    if (data_inizio && !DATA_RE.test(data_inizio)) {
      return res.status(400).json({ error: 'Formato inizio non valido (AAAA-MM-GG).' });
    }
    if (data_inizio && scadenza && scadenza < data_inizio) {
      return res.status(400).json({ error: 'La scadenza non può essere prima dell\'inizio.' });
    }
    const updatePayload = {
      nome,
      cognome,
      is_tennis_member: sport === 'tennis' || sport === 'both',
      is_padel_member: sport === 'padel' || sport === 'both',
      data_inizio: data_inizio || null,
      scadenza: scadenza || null
    };
    if (telefono !== undefined) {
      const { numero = null, errore } = telefono ? leggiTelefono(telefono) : {};
      if (errore) return res.status(400).json({ error: errore });
      updatePayload.telefono = numero;
    }
    for (const [permesso, valore] of Object.entries({ is_direttivo, attivo })) {
      if (valore === undefined) continue;
      if (typeof valore !== 'boolean') return res.status(400).json({ error: 'Permesso non valido.' });
      updatePayload[permesso] = valore;
    }
    // Un admin non si disattiva dall'app: resterebbe chiuso fuori
    if (attivo === false) {
      const chi = await fetch(SUPABASE_URL + '/rest/v1/' + tabella + filtro + '&select=is_admin', { headers });
      if (!chi.ok) return res.status(500).json({ error: 'Non riesco a controllare il tesserato. Riprova.' });
      if ((await chi.json()).some(t => t.is_admin === true)) {
        return res.status(409).json({ error: 'Un admin non si può disattivare dall\'app.' });
      }
    }

    // Chi è in prova è un ospite: nel direttivo ci può stare solo dopo aver fatto la tessera
    if (is_direttivo === true && await inProva(id)) {
      return res.status(409).json({ error: 'Chi è in prova non può stare nel direttivo: prima va fatta la tessera.' });
    }

    // Una tessera nuova si accende segnando il pagamento, non da qui
    if (attivo === true && ((await daPagare(encodeURIComponent(id))) || {}).nuova) {
      return res.status(409).json({ error: 'Manca il pagamento: l\'accesso si apre con «Segna pagato».' });
    }

    // select=id: la riga intera contiene anche PIN cifrato e chiavi della verifica in due passaggi
    const updRes = await fetch(SUPABASE_URL + '/rest/v1/' + tabella + filtro + '&select=id', {
      method: 'PATCH', headers, body: JSON.stringify(updatePayload)
    });
    if (!updRes.ok) {
      const err = await updRes.json().catch(() => ({}));
      return res.status(500).json({ error: 'Errore modifica utente: ' + (err.message || updRes.statusText) });
    }
    const aggiornato = await updRes.json();
    if (!aggiornato.length) {
      return res.status(404).json({ error: 'Utente non trovato.' });
    }
    return res.status(200).json({ success: true });

  } catch (e) {
    return res.status(500).json({ error: 'Errore imprevisto: ' + e.message });
  }
};
