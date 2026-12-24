// ============================================================
// Creazione e rinnovo delle tessere, condivisi dagli endpoint /api
// ============================================================
// Chi può farlo lo decide l'endpoint: l'admin da «Tesserati»
// (create-user.js), admin e direttivo da una richiesta (richieste.js).
// ============================================================

const { randomInt } = require('crypto');
const { db } = require('./db.js');

const CARATTERI = 'abcdefghijklmnopqrstuvwxyz0123456789';
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

// Codice per entrare: 't' e altri 11 caratteri, mai uguale a uno che c'è già
async function codiceNuovo() {
  for (let tentativo = 0; tentativo < 20; tentativo++) {
    let codice = 't';
    while (codice.length < 12) codice += CARATTERI[randomInt(CARATTERI.length)];
    if (!(await db('Tesserati?select=id&codice=eq.' + codice)).length) return codice;
  }
  throw new Error('non riesco a trovare un codice libero');
}

// Dicono perché i dati non vanno bene; vuoto se è tutto a posto
function erroreDate(inizio, scadenza) {
  if (!DATA_RE.test(inizio || '') || !DATA_RE.test(scadenza || '')) return 'Inizio e scadenza della tessera sono obbligatori (AAAA-MM-GG).';
  return scadenza < inizio ? 'La scadenza non può essere prima dell\'inizio.' : '';
}

function erroreTessera({ nome, cognome, sport, data_inizio, scadenza }) {
  if (![nome, cognome].every(n => typeof n === 'string' && n.trim())) return 'Nome e Cognome sono obbligatori.';
  if (!['tennis', 'padel', 'both'].includes(sport)) return 'Seleziona uno sport valido.';
  return erroreDate(data_inizio, scadenza);
}

// Prima si passa da erroreTessera. is_admin si dà solo da Supabase
async function creaTesserato({ nome, cognome, sport, data_inizio, scadenza, is_direttivo }) {
  const codice = await codiceNuovo();
  await db('Tesserati', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      nome: nome.trim(), cognome: cognome.trim(), codice,
      is_tennis_member: sport !== 'padel',
      is_padel_member: sport !== 'tennis',
      data_inizio, scadenza,
      is_admin: false, is_direttivo: is_direttivo === true
    })
  });
  // Il livello serve solo per dirlo nella risposta
  const livello = await db('rpc/livello_tessera', {
    method: 'POST', body: JSON.stringify({ p_inizio: data_inizio, p_scadenza: scadenza })
  }).catch(() => null);
  return { codice, livello };
}

const rinnovaTesserato = (id, data_inizio, scadenza) => db('Tesserati?id=eq.' + id, {
  method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ data_inizio, scadenza })
});

// Chi ha già una tessera con questo nome, anche scritto al contrario, senza badare a maiuscole e accenti
const soloLettere = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
async function giaTesserato(nome, cognome) {
  const chi = [soloLettere(nome + ' ' + cognome), soloLettere(cognome + ' ' + nome)];
  const tutti = await db('Tesserati?select=id,nome,cognome,attivo,scadenza&order=scadenza.desc.nullsfirst');
  return tutti.find(t => chi.includes(soloLettere((t.nome || '') + ' ' + (t.cognome || '')))) || null;
}

module.exports = { erroreDate, erroreTessera, creaTesserato, rinnovaTesserato, giaTesserato };
