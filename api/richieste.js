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
//                 'tessera'   { nome, cognome, telefono, sport, data_inizio, scadenza, pagato_a } la crea;
//                             prova: true al posto di pagato_a la dà gratis (lib/prove.js)
//                 'rinnova'   { data_inizio, scadenza, pagato_a } anche per chi è in prova e fa la tessera
//                 'pagato'    { pagato_a } segna il pagamento che mancava
//                 pagato_a è l'id di chi ha preso i soldi, null se è da pagare
//                 'tessera', 'rinnova' e 'pagato': all'admin serve la verifica in due passaggi
// ============================================================

const { waitUntil } = require('@vercel/functions');
const { limiteTentativi, azzeraTentativi, isAdminVerificato, sessionIdDaToken } = require('../lib/admin-check.js');
const { avvisa } = require('../lib/notifiche.js');
const { db } = require('../lib/db.js');
const { leggiTelefono } = require('../lib/telefono.js');
const { APP_VECCHIA, erroreDate, erroreTessera, creaTesserato, daPagare, siRinnova, rinnovaTesserato, giaTesserato, DOPPIONE, nomeDi } = require('../lib/tessere.js');
const { direttivoAttivo, leggiPagamento, comePagata, segnaPagato, avvisaPagamento } = require('../lib/pagamenti.js');
const { leggiProva, inProva, avvisaProva } = require('../lib/prove.js');

const SUPABASE_URL = 'https://smwtbonxhvhrnyukrluw.supabase.co';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// ---------- LIMITI ALL'INVIO ----------
// Il modulo è pubblico: senza limiti chiunque potrebbe riempire il pannello.
// Si usano gli stessi contatori dell'accesso (check_rate_limit).
const CONTATORE = -3;       // -1 è l'accesso, -2 la verifica in due passaggi
const MAX_CONNESSIONE = 5;  // all'ora, dalla stessa connessione
const MAX_GIORNO = 30;      // in 24 ore, tra tutti: poi il modulo si chiude
const TUTTE = 'richieste-totale';
// Lunghezza dei testi, come in js/richieste-contatto.js: pochi testi enormi basterebbero a non far più aprire il pannello
const MAX_NOME = 60;
const MAX_MESSAGGIO = 1000;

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
  return { ok: true, richiedente: checkData[0], authId: authUser.id, sessionId: sessionIdDaToken(userToken) };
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

// ---------- CHI SE NE OCCUPA ----------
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
// La crea o la rinnova anche il direttivo: resta scritto nella nota chi è stato. Senza richiesta si passa
// da api/create-user.js; permessi, modifiche ed eliminazione sono solo dell'admin (api/update-user.js)
async function tessera(res, corpo, richiedente) {
  const { id, azione, data_inizio, scadenza, pagato_a } = corpo;
  const [richiesta] = await db('richieste_direttivo?select=id,nome,cognome,telefono&stato=neq.respinta&id=eq.' + encodeURIComponent(id));
  if (!richiesta) return res.status(409).json({ error: 'Questa richiesta è stata respinta o eliminata.' });

  if (azione === 'tessera') {
    const dati = { telefono: richiesta.telefono, ...corpo, is_direttivo: false };
    const errore = erroreTessera(dati);
    if (errore) return res.status(400).json({ error: errore });
    const admin = richiedente.is_admin === true;
    const { errore: senzaPagamento, pagamento, prova } = corpo.prova === true ? leggiProva(dati, richiedente, admin) : await leggiPagamento(pagato_a, richiedente);
    if (senzaPagamento) return res.status(400).json({ error: senzaPagamento });
    if (await giaTesserato(corpo.nome, corpo.cognome)) {
      return res.status(409).json({ error: DOPPIONE });
    }
    const creato = await creaTesserato(dati, { pagamento, prova });
    // La tessera ormai c'è: anche se la richiesta non si aggiorna, il codice va mostrato
    await segnaFatta(richiesta, richiedente, 'Tessera creata' + (prova ? ', in prova fino al ' + scadenza.split('-').reverse().join('/') : comePagata(pagamento)))
      .catch(e => console.error('Richiesta non aggiornata —', e.message));
    const persona = { nome: dati.nome, cognome: dati.cognome }; // dati.id è quello della richiesta
    if (!prova) avvisaSePagata(richiedente, persona, pagamento);
    else if (!admin) avvisaProva(richiedente, persona, scadenza);
    return res.status(201).json({ success: true, ...creato });
  }

  const gia = await giaTesserato(richiesta.nome, richiesta.cognome);
  if (azione === 'tesserato') return res.status(200).json({ success: true, gia: gia && { ...gia, da_pagare: await daPagare(gia.id), in_prova: await inProva(gia.id) } });

  const { errore: senzaPagamento, pagamento } = await leggiPagamento(pagato_a, richiedente);
  if (senzaPagamento) return res.status(400).json({ error: senzaPagamento });
  if (azione === 'pagato') {
    if (!pagamento.pagato_a) return res.status(400).json({ error: 'Scegli a chi ha pagato.' });
    if (!gia || !await segnaPagato(gia.id, pagamento)) {
      return res.status(409).json({ error: 'Qui non c\'è più niente da pagare: forse l\'ha già segnato un altro.' });
    }
    await segnaFatta(richiesta, richiedente, 'Tessera pagata a ' + pagamento.pagato_a);
    avvisaSePagata(richiedente, gia, pagamento);
    return res.status(200).json({ success: true });
  }

  const errore = erroreDate(data_inizio, scadenza);
  if (errore) return res.status(400).json({ error: errore });
  if (!await siRinnova(gia, scadenza)) {
    return res.status(409).json({ error: 'Questa tessera non si può rinnovare: riapri la richiesta e controlla.' });
  }
  const dopoProva = await inProva(gia.id);
  // Chi non ha ancora il telefono sulla tessera prende quello della richiesta
  await rinnovaTesserato(gia.id, data_inizio, scadenza, pagamento, gia.telefono ? undefined : leggiTelefono(richiesta.telefono).numero);
  await segnaFatta(richiesta, richiedente, 'Tessera ' + (dopoProva ? 'creata dopo la prova,' : 'rinnovata') + ' fino al ' + scadenza.split('-').reverse().join('/') + comePagata(pagamento));
  avvisaSePagata(richiedente, gia, pagamento);
  return res.status(200).json({ success: true });
}

// L'admin riceve un avviso per ogni pagamento segnato dal direttivo
const avvisaSePagata = (richiedente, t, pagamento) => pagamento.pagato_a && richiedente.is_admin !== true && avvisaPagamento(richiedente, t, pagamento);

// Passa tra le lavorate, con una nota su che cosa si è fatto
const segnaFatta = (richiesta, richiedente, fatto) =>
  cambiaNote(richiesta.id, righe => [...righe, rigaNota(richiedente, fatto)], { stato: 'lavorata', ...firma(richiedente) });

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
  if (togli && (chi !== nomeDi(richiedente) || /^Tessera (creata|rinnovata|pagata)/.test(scritto))) {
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

// ---------- POST: crea richiesta (PUBBLICA) ----------
async function creaRichiesta(req, res) {
  const body = req.body || {};
  const testo = v => typeof v === 'string' ? v.trim() : '';
  const nome = testo(body.nome).replace(/\s+/g, ' ');
  const cognome = testo(body.cognome).replace(/\s+/g, ' ');
  const { numero: telefono, errore: erroreTelefono } = leggiTelefono(body.telefono);
  const sport = testo(body.sport) || null;
  const messaggio = testo(body.messaggio) || null;
  const privacy_ok = body.privacy_ok === true;
  const codice_ospite_originale = testo(body.codice_ospite_originale) || null;

  // Validazione
  if (!nome || !cognome || !body.telefono) {
    return res.status(400).json({ error: 'Nome, cognome e telefono sono obbligatori.' });
  }
  if (nome.length > MAX_NOME || cognome.length > MAX_NOME) {
    return res.status(400).json({ error: `Nome e cognome possono avere al massimo ${MAX_NOME} caratteri.` });
  }
  if (messaggio && messaggio.length > MAX_MESSAGGIO) {
    return res.status(400).json({ error: `Il messaggio può avere al massimo ${MAX_MESSAGGIO} caratteri: accorcialo un po'.` });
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
    if (codice_ospite_originale.length > 20) return res.status(400).json({ error: 'Codice ospite non valido.' });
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
    console.error('Richiesta non salvata —', await insRes.text());
    return res.status(500).json({ error: 'Non riesco a salvare la richiesta. Riprova tra poco.' });
  }
  // Parte dopo la risposta: chi scrive non aspetta, e se non riesce la richiesta è comunque salva
  waitUntil(avvisaNuovaRichiesta().catch(e => console.error('Avvisi non partiti —', e.message)));
  return res.status(200).json({ success: true });
}

// ---------- POST: azioni admin ----------
async function azioneAdmin(req, res, { richiedente, authId, sessionId }) {
  const { id, azione } = req.body || {};
  if (azione === 'riapri') {
    await azzeraTentativi(TUTTE, CONTATORE);
    return res.status(200).json({ success: true });
  }
  if (!id || !['lavorata', 'respinta', 'archiviata', 'nota', 'elimina', 'assegna', 'tesserato', 'tessera', 'rinnova', 'pagato'].includes(azione)) {
    return res.status(400).json({ error: 'Parametri non validi.' });
  }
  // L'admin legge e lavora le richieste anche senza verifica in due passaggi, ma tessere e pagamenti no,
  // come in api/create-user.js. Il direttivo non ce l'ha: per lui basta il suo permesso
  if (['tessera', 'rinnova', 'pagato'].includes(azione) && richiedente.is_admin === true && !(await isAdminVerificato(authId, sessionId))) {
    return res.status(403).json({ error: 'Per tessere e pagamenti serve la verifica in due passaggi: accendi la modalità amministratore in Gestione e riprova.' });
  }
  if (azione === 'elimina') return await eliminaRichiesta(res, id);
  if (azione === 'assegna') return await assegna(res, req.body, richiedente);
  if (['tesserato', 'tessera', 'rinnova', 'pagato'].includes(azione)) return await tessera(res, req.body, richiedente);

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
      return await azioneAdmin(req, res, auth);
    }
    return res.status(405).json({ error: 'Metodo non consentito' });

  } catch (e) {
    return res.status(500).json({ error: 'Errore imprevisto: ' + e.message });
  }
};
