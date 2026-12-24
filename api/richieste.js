// ============================================================
// API Route Vercel — Richieste di contatto con il direttivo
// ============================================================
// GET  -> elenco richieste e chi può occuparsene (solo admin/direttivo autenticato)
// POST -> azione: 'crea' (PUBBLICA, con limiti contro le raffiche)
//         solo admin/direttivo:
//                 'lavorata' | 'respinta' | 'archiviata' |
//                 'elimina' | 'riapri'
//                 'nota'      { testo } la aggiunge, { togli } toglie una riga scritta da chi chiama
//                 'assegna'   { a, da } chi se ne occupa: a null = nessuno, da = chi risultava prima
//                 'tesserato' dice se chi ha scritto ha già una tessera
//                 'tessera'   { nome, cognome, sport, data_inizio, scadenza } la crea
//                 'rinnova'   { data_inizio, scadenza }
// ============================================================

const { waitUntil } = require('@vercel/functions');
const { limiteTentativi, azzeraTentativi } = require('../lib/admin-check.js');
const { avvisa } = require('../lib/notifiche.js');
const { db } = require('../lib/db.js');
const { erroreDate, erroreTessera, creaTesserato, rinnovaTesserato, giaTesserato } = require('../lib/tessere.js');

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// ---------- LIMITI ALL'INVIO ----------
// Il modulo è pubblico: senza limiti chiunque potrebbe riempire il pannello.
// Si usano gli stessi contatori dell'accesso (check_rate_limit).
const CONTATORE = -3;       // -1 è l'accesso, -2 la verifica in due passaggi
const MAX_CONNESSIONE = 5;  // all'ora, dalla stessa connessione
const MAX_GIORNO = 30;      // in 24 ore, tra tutti: poi il modulo si chiude
const TUTTE = 'richieste-totale';

const INTESTAZIONI = { apikey: SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SERVICE_ROLE_KEY };

// Se il modulo si è chiuso per troppe richieste dice quando riapre, altrimenti null
async function chiusoFino() {
  const r = await fetch(
    SUPABASE_URL + '/rest/v1/delete_booking_attempts?select=failure_count,first_attempt_at&booking_id=eq.' + CONTATORE + '&ip=eq.' + TUTTE,
    { headers: INTESTAZIONI }
  );
  const [c] = r.ok ? await r.json() : [];
  if (!c || c.failure_count < MAX_GIORNO) return null;
  const riapre = new Date(new Date(c.first_attempt_at).getTime() + 24 * 3600 * 1000);
  return riapre > new Date() ? riapre.toISOString() : null;
}

async function haRichiestaInAttesa(telefono) {
  const r = await fetch(
    SUPABASE_URL + '/rest/v1/richieste_direttivo?select=id&limit=1&stato=eq.nuova&telefono=eq.' + encodeURIComponent(telefono),
    { headers: INTESTAZIONI }
  );
  if (!r.ok) throw new Error('richieste non leggibili');
  return (await r.json()).length > 0;
}

// ---------- AUTH ADMIN/DIRETTIVO ----------
async function verificaDirettivoOAdmin(req) {
  const authHeader = req.headers['authorization'] || '';
  const userToken = authHeader.replace(/^Bearer\s+/i, '');

  if (!userToken) {
    return { ok: false, status: 401, error: 'Devi essere autenticato.' };
  }

  const userRes = await fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: 'Bearer ' + userToken
    }
  });
  if (!userRes.ok) {
    return { ok: false, status: 401, error: 'Sessione non valida.' };
  }

  const authUser = await userRes.json();

  const checkRes = await fetch(
    SUPABASE_URL + '/rest/v1/Tesserati?select=id,nome,cognome,is_admin,is_direttivo,attivo&auth_id=eq.' + encodeURIComponent(authUser.id),
    {
      headers: {
        apikey: SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + SERVICE_ROLE_KEY
      }
    }
  );
  const checkData = await checkRes.json();

  if (!checkRes.ok || !checkData.length) {
    return { ok: false, status: 403, error: 'Non hai i permessi.' };
  }
  // Richieste: admin e direttivo accedono col solo flag (senza verifica 2FA)
  // Chi è stato disattivato esce subito, anche se la sua sessione è ancora aperta
  if (checkData[0].attivo === false || (checkData[0].is_admin !== true && checkData[0].is_direttivo !== true)) {
    return { ok: false, status: 403, error: 'Non hai i permessi.' };
  }
  return { ok: true, richiedente: checkData[0] };
}

// ---------- GET: elenco richieste ----------
async function listaRichieste(req, res) {
  const stato = (req.query && req.query.stato) ? req.query.stato : null;
  const [richieste, direttivo, chiuso_fino] = await Promise.all([
    db('richieste_direttivo'
      + '?select=id,created_at,nome,cognome,telefono,sport,messaggio,privacy_ok,codice_ospite_originale,stato,note_direttivo,gestita_da,gestita_il'
      + ',assegnata:Tesserati(id,nome,cognome)' // tramite destinatario_id
      + '&order=created_at.desc' + (stato ? '&stato=eq.' + encodeURIComponent(stato) : '')),
    direttivoAttivo().catch(() => []), // senza, le richieste si vedono lo stesso
    chiusoFino()
  ]);
  return res.status(200).json({ success: true, richieste, direttivo, chiuso_fino });
}

// Da un'app rimasta aperta durante un aggiornamento arrivano dati incompleti
const APP_VECCHIA = 'È uscita una versione nuova dell\'app: chiudila e riaprila.';

// ---------- CHI SE NE OCCUPA ----------
// Admin e direttivo che riescono a entrare: solo a loro si può affidare una richiesta
async function direttivoAttivo() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const persone = await db('Tesserati?select=id,nome,cognome,scadenza&attivo=not.is.false&or=(is_direttivo.is.true,is_admin.is.true)&order=nome,cognome');
  return persone.filter(p => !p.scadenza || p.scadenza >= oggi).map(({ id, nome, cognome }) => ({ id, nome, cognome }));
}

// Si scrive solo se risulta ancora com'era sul telefono di chi tocca: in due non la prendono insieme
async function assegna(res, { id, a, da }, richiedente) {
  if (a === undefined) return res.status(400).json({ error: APP_VECCHIA });
  const persona = a ? (await direttivoAttivo()).find(p => p.id === Number(a)) : null;
  if (a && !persona) return res.status(400).json({ error: 'Questa persona non può occuparsi delle richieste.' });

  const cambiate = await db('richieste_direttivo?select=id&stato=eq.nuova&id=eq.' + encodeURIComponent(id)
    + '&destinatario_id=' + (da ? 'eq.' + encodeURIComponent(da) : 'is.null'), {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ destinatario_id: persona && persona.id })
  });
  if (!cambiate.length) return res.status(409).json({ error: 'Intanto qualcun altro l\'ha cambiata: controlla chi se ne occupa.' });

  // Chi se la prende da solo lo sa già
  const avvisato = !persona || persona.id === richiedente.id ? null : (await avvisa({
    tag: 'richiesta-' + id, titolo: 'Una richiesta per te', testo: 'Te l\'ha affidata ' + richiedente.nome + '. Tocca per aprirla.'
  }, persona.id).catch(() => 0)) > 0;
  return res.status(200).json({ success: true, avvisato });
}

// ---------- DALLA RICHIESTA ALLA TESSERA ----------
// La crea o la rinnova anche il direttivo, per questo si parte sempre da una richiesta. Il resto è solo
// dell'admin (api/create-user.js e api/update-user.js): permessi, modifiche, eliminazione
async function tessera(res, corpo, richiedente) {
  const { id, azione, data_inizio, scadenza } = corpo;
  const [richiesta] = await db('richieste_direttivo?select=id,nome,cognome&stato=neq.respinta&id=eq.' + encodeURIComponent(id));
  if (!richiesta) return res.status(409).json({ error: 'Questa richiesta è stata respinta o eliminata.' });

  if (azione === 'tessera') {
    const errore = erroreTessera(corpo);
    if (errore) return res.status(400).json({ error: errore });
    if (await giaTesserato(corpo.nome, corpo.cognome)) {
      return res.status(409).json({ error: 'C\'è già un tesserato con questo nome. Se è un\'altra persona, la crea l\'admin da Tesserati.' });
    }
    const creato = await creaTesserato({ ...corpo, is_direttivo: false });
    // La tessera ormai c'è: anche se la richiesta non si aggiorna, il codice va mostrato
    await segnaFatta(richiesta, richiedente, 'Tessera creata').catch(e => console.error('Richiesta non aggiornata —', e.message));
    return res.status(201).json({ success: true, ...creato });
  }

  const gia = await giaTesserato(richiesta.nome, richiesta.cognome);
  if (azione === 'tesserato') return res.status(200).json({ success: true, gia });

  const errore = erroreDate(data_inizio, scadenza);
  if (errore) return res.status(400).json({ error: errore });
  if (!gia || gia.attivo === false || !gia.scadenza || scadenza <= gia.scadenza) {
    return res.status(409).json({ error: 'Questa tessera non si può rinnovare: riapri la richiesta e controlla.' });
  }
  await rinnovaTesserato(gia.id, data_inizio, scadenza);
  await segnaFatta(richiesta, richiedente, 'Tessera rinnovata fino al ' + scadenza.split('-').reverse().join('/'));
  return res.status(200).json({ success: true });
}

// Passa tra le lavorate, con una nota su che cosa si è fatto
const segnaFatta = (richiesta, richiedente, fatto) =>
  cambiaNote(richiesta.id, righe => [...righe, rigaNota(richiedente, fatto)], { stato: 'lavorata', ...firma(richiedente) });

const nomeDi = p => ((p.nome || '') + ' ' + (p.cognome || '')).replace(/\s+/g, ' ').trim();
const firma = richiedente => ({ gestita_da: nomeDi(richiedente), gestita_il: new Date().toISOString() });

// ---------- NOTE ----------
// Una per riga: «24/12/2026, 19:20 Gavino Primo: non risponde». Le legge così anche js/admin-richieste.js.
// Si aggiungono e basta: ognuno può togliere le sue, tranne quelle scritte dal server sulla tessera
const NOTA = /^\d\d\/\d\d\/\d{4}, \d\d:\d\d (.+?): (.*)$/;
const rigaNota = (chi, testo) => new Date().toLocaleString('it-IT', {
  timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
}) + ' ' + nomeDi(chi) + ': ' + testo;

async function nota(res, { id, testo, togli }, richiedente) {
  if (testo === undefined && togli === undefined) return res.status(400).json({ error: APP_VECCHIA });
  const nuova = [...String(testo || '').replace(/\s+/g, ' ').trim()].slice(0, 300).join('');
  if (!nuova && !togli) return res.status(400).json({ error: 'Scrivi la nota.' });
  const [, chi, scritto] = String(togli || '').match(NOTA) || [];
  if (togli && (chi !== nomeDi(richiedente) || /^Tessera (creata|rinnovata)/.test(scritto))) {
    return res.status(403).json({ error: 'Puoi togliere solo le note che hai scritto tu.' });
  }

  let troppe = false;
  const riuscita = await cambiaNote(id, righe => {
    if (togli) return righe.filter(riga => riga !== togli);
    troppe = righe.join('').length + nuova.length > 2000;
    return troppe ? righe : [...righe, rigaNota(richiedente, nuova)];
  });
  if (!riuscita) return res.status(409).json({ error: 'Questa richiesta è stata eliminata.' });
  if (troppe) return res.status(409).json({ error: 'Su questa richiesta ci sono già troppe note.' });
  return res.status(200).json({ success: true });
}

// Parte sempre dalle note di adesso: se intanto ne arriva un'altra riprova, così non se ne perde nessuna.
// cambia: riceve le righe e risponde con quelle da salvare. Risponde false se la richiesta non c'è più
async function cambiaNote(id, cambia, altro) {
  const dove = 'richieste_direttivo?select=id,note_direttivo&id=eq.' + encodeURIComponent(id);
  for (let volta = 0; volta < 8; volta++) {
    const [r] = await db(dove);
    if (!r) return false;
    const prima = r.note_direttivo;
    const cambiate = await db(dove + '&note_direttivo=' + (prima === null ? 'is.null' : 'eq.' + encodeURIComponent(prima)), {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ ...altro, note_direttivo: cambia((prima || '').split('\n').filter(Boolean)).join('\n') || null })
    });
    if (cambiate.length) return true;
  }
  throw new Error('troppe modifiche insieme, riprova');
}

// ---------- AVVISO AD ADMIN E DIRETTIVO ----------
// Niente nome né numero: sul telefono si legge anche a schermo bloccato
async function avvisaNuovaRichiesta() {
  const [chiuso, r] = await Promise.all([
    chiusoFino(),
    fetch(SUPABASE_URL + '/rest/v1/richieste_direttivo?select=id&stato=eq.nuova', { headers: INTESTAZIONI })
  ]);
  const quante = r.ok ? (await r.json()).length : 0;
  await avvisa(chiuso
    ? { tag: 'modulo', titolo: 'Modulo richieste chiuso', testo: 'Troppe richieste in un giorno. Se vuoi, puoi riaprirlo dal pannello.' }
    : { tag: 'richieste', titolo: 'Nuova richiesta di contatto', testo: quante > 1 ? 'Da lavorare ce ne sono ' + quante + '.' : 'Tocca per aprirla.' });
}

// ---------- TELEFONO ----------
// Controlla quante cifre ha e lo mette in un formato unico: «+39 333 1234567».
// Italia: cellulare 10 cifre, fisso da 9 a 11. Estero: con + o 00 davanti.
// Le stesse regole sono in js/richieste-contatto.js, per avvisare subito chi scrive.
function leggiTelefono(testo) {
  const n = String(testo || '').replace(/[^\d+]/g, '').replace(/^00/, '+');
  if (/^\+(?!39)/.test(n)) {
    return /^\+[1-9]\d{7,14}$/.test(n) ? { numero: n } : { errore: 'Numero estero non valido: controlla le cifre dopo il +.' };
  }
  const valido = c => /^(3\d{9}|0\d{8,10})$/.test(c);
  let cifre = n.replace(/^\+39/, '').replace(/\D/g, '');
  if (!valido(cifre) && cifre.startsWith('39') && valido(cifre.slice(2))) cifre = cifre.slice(2); // 39 scritto senza il +
  const cellulare = cifre[0] === '3';
  if (valido(cifre)) return { numero: '+39 ' + (cellulare ? cifre.slice(0, 3) + ' ' + cifre.slice(3) : cifre) };
  if (cellulare) return { errore: 'Numero troppo ' + (cifre.length < 10 ? 'corto' : 'lungo') + ': un cellulare ha 10 cifre.' };
  if (cifre[0] === '0') return { errore: cifre.length < 9 ? 'Numero troppo corto: un fisso ha almeno 9 cifre, per esempio 079 123456.' : 'Numero troppo lungo: un fisso ha al massimo 11 cifre.' };
  return { errore: 'Controlla il numero: un cellulare inizia per 3, un fisso per 0.' };
}

// ---------- POST: crea richiesta (PUBBLICA) ----------
async function creaRichiesta(req, res) {
  const body = req.body || {};
  const nome = (body.nome || '').trim();
  const cognome = (body.cognome || '').trim();
  const { numero: telefono, errore: erroreTelefono } = leggiTelefono(body.telefono);
  const sport = (body.sport || '').trim() || null;
  const messaggio = (body.messaggio || '').trim() || null;
  const privacy_ok = body.privacy_ok === true;
  const codice_ospite_originale = (body.codice_ospite_originale || '').trim() || null;

  // Validazione
  if (!nome || !cognome || !body.telefono) {
    return res.status(400).json({ error: 'Nome, cognome e telefono sono obbligatori.' });
  }
  if (erroreTelefono) return res.status(400).json({ error: erroreTelefono });
  if (!privacy_ok) {
    return res.status(400).json({ error: 'Devi accettare il trattamento dei dati.' });
  }
  if (!['tennis', 'padel', 'both'].includes(sport)) {
    return res.status(400).json({ error: 'Sport non valido.' });
  }

  // Anti-spam: se arriva un codice_ospite_originale, deve esistere
  // ed essere SCADUTO (o inattivo). Altrimenti rifiuto.
  if (codice_ospite_originale) {
    const checkRes = await fetch(
      SUPABASE_URL + '/rest/v1/Ospiti?select=id,scadenza,attivo&codice=eq.' + encodeURIComponent(codice_ospite_originale),
      {
        headers: {
          apikey: SERVICE_ROLE_KEY,
          Authorization: 'Bearer ' + SERVICE_ROLE_KEY
        }
      }
    );
    const rows = await checkRes.json();
    if (!checkRes.ok || !rows.length) {
      return res.status(400).json({ error: 'Codice ospite non valido.' });
    }
    const ospite = rows[0];
    const oggi = new Date().toISOString().slice(0, 10);
    const scaduto = ospite.scadenza && ospite.scadenza < oggi;
    const inattivo = ospite.attivo === false;
    if (!scaduto && !inattivo) {
      return res.status(400).json({ error: 'Il codice ospite non è scaduto: puoi ancora prenotare.' });
    }
  }

  // Limiti. L'indirizzo di chi scrive lo mette Vercel: non si può falsificare
  const connessione = 'richieste:' + (req.headers['x-real-ip'] || 'sconosciuta');
  if (!(await limiteTentativi(connessione, CONTATORE, MAX_CONNESSIONE, 60))) {
    return res.status(429).json({ error: 'Da questa connessione sono già partite troppe richieste. Riprova tra un\'ora.' });
  }
  if (await haRichiestaInAttesa(telefono)) return res.status(200).json({ success: true, gia_presente: true });
  if (!(await limiteTentativi(TUTTE, CONTATORE, MAX_GIORNO, 24 * 60))) {
    return res.status(429).json({ error: 'Oggi sono arrivate troppe richieste e il modulo è chiuso. Riprova domani o passa al circolo.' });
  }

  const insertPayload = {
    nome, cognome, telefono, sport, messaggio, privacy_ok,
    codice_ospite_originale,
    stato: 'nuova'
  };

  const insRes = await fetch(SUPABASE_URL + '/rest/v1/richieste_direttivo', {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: 'Bearer ' + SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify(insertPayload)
  });

  if (!insRes.ok) {
    const t = await insRes.text();
    return res.status(500).json({ error: 'Errore salvataggio richiesta: ' + t });
  }
  // Parte dopo la risposta: chi scrive non aspetta, e se non riesce la richiesta è comunque salva
  waitUntil(avvisaNuovaRichiesta().catch(e => console.error('Avvisi non partiti —', e.message)));
  return res.status(200).json({ success: true });
}

// ---------- POST: azioni admin ----------
async function azioneAdmin(req, res, richiedente) {
  const { id, azione } = req.body || {};
  if (azione === 'riapri') {
    await azzeraTentativi(TUTTE, CONTATORE);
    return res.status(200).json({ success: true });
  }
  if (!id || !['lavorata', 'respinta', 'archiviata', 'nota', 'elimina', 'assegna', 'tesserato', 'tessera', 'rinnova'].includes(azione)) {
    return res.status(400).json({ error: 'Parametri non validi.' });
  }
  if (azione === 'elimina') return await eliminaRichiesta(res, id);
  if (azione === 'assegna') return await assegna(res, req.body, richiedente);
  if (['tesserato', 'tessera', 'rinnova'].includes(azione)) return await tessera(res, req.body, richiedente);

  if (azione === 'nota') return await nota(res, req.body, richiedente);

  await db('richieste_direttivo?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ stato: azione, ...firma(richiedente) })
  });
  return res.status(200).json({ success: true });
}

// ---------- POST: elimina, solo se non è più da lavorare ----------
async function eliminaRichiesta(res, id) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/richieste_direttivo?select=id&stato=neq.nuova&id=eq.' + encodeURIComponent(id), {
    method: 'DELETE',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: 'Bearer ' + SERVICE_ROLE_KEY,
      Prefer: 'return=representation'
    }
  });
  if (!r.ok) return res.status(500).json({ error: 'Errore eliminazione richiesta.' });
  if (!(await r.json()).length) {
    return res.status(409).json({ error: 'Richiesta già eliminata o ancora da lavorare.' });
  }
  return res.status(200).json({ success: true });
}

// ---------- HANDLER ----------
module.exports = async function handler(req, res) {
  if (!SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: 'Configurazione server incompleta.' });
  }

  try {
    // POST crea: PUBBLICA, salta auth
    if (req.method === 'POST' && req.body && req.body.azione === 'crea') {
      return await creaRichiesta(req, res);
    }

    // Tutto il resto richiede admin/direttivo
    const auth = await verificaDirettivoOAdmin(req);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

    if (req.method === 'GET') {
      return await listaRichieste(req, res);
    }
    if (req.method === 'POST') {
      return await azioneAdmin(req, res, auth.richiedente);
    }
    return res.status(405).json({ error: 'Metodo non consentito' });

  } catch (e) {
    return res.status(500).json({ error: 'Errore imprevisto: ' + e.message });
  }
};
