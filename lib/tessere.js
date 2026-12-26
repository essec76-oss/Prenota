// ============================================================
// Creazione e rinnovo delle tessere, condivisi dagli endpoint /api
// ============================================================
// Chi può farlo lo decide l'endpoint: da «Tesserati» (create-user.js)
// o da una richiesta (richieste.js), con le stesse regole per il direttivo.
// ============================================================

const { randomInt } = require('crypto');
const { db } = require('./db.js');
const { leggiTelefono } = require('./telefono.js');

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

// Da un'app rimasta aperta durante un aggiornamento arrivano dati incompleti
const APP_VECCHIA = 'È uscita una versione nuova dell\'app: chiudila e riaprila.';

// Dicono perché i dati non vanno bene; vuoto se è tutto a posto
function erroreDate(inizio, scadenza) {
  if (!DATA_RE.test(inizio || '') || !DATA_RE.test(scadenza || '')) return 'Inizio e scadenza della tessera sono obbligatori (AAAA-MM-GG).';
  return scadenza < inizio ? 'La scadenza non può essere prima dell\'inizio.' : '';
}

function erroreTessera({ nome, cognome, telefono, sport, data_inizio, scadenza }) {
  if (![nome, cognome].every(n => typeof n === 'string' && n.trim())) return 'Nome e Cognome sono obbligatori.';
  if (telefono === undefined) return APP_VECCHIA;
  if (!telefono) return 'Il telefono è obbligatorio.';
  const { errore } = leggiTelefono(telefono);
  if (errore) return errore;
  if (!['tennis', 'padel', 'both'].includes(sport)) return 'Seleziona uno sport valido.';
  return erroreDate(data_inizio, scadenza);
}

// Se non si riesce a calcolare resta vuoto
const livelloTessera = (data_inizio, scadenza) => db('rpc/livello_tessera', {
  method: 'POST', body: JSON.stringify({ p_inizio: data_inizio, p_scadenza: scadenza })
}).catch(() => null);

// pagamento: i campi preparati da leggiPagamento (lib/pagamenti.js), vuoto se è da pagare
const aggiungiPagamento = (tesserato_id, nuova, data_inizio, scadenza, pagamento) => db('pagamenti', {
  method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ tesserato_id, nuova, data_inizio, scadenza, ...pagamento })
});

// Prima si passa da erroreTessera. is_admin si dà solo da Supabase.
// Nasce spenta: la accende il database insieme al pagamento, o alla prova se è gratis (lib/prove.js)
// Nel direttivo si nasce solo con la tessera Gold: agli altri il permesso lo può dare dopo l'admin (api/update-user.js)
async function creaTesserato({ nome, cognome, telefono, sport, data_inizio, scadenza, is_direttivo }, { pagamento, prova }) {
  const codice = await codiceNuovo();
  const livello = prova ? null : await livelloTessera(data_inizio, scadenza);
  const [{ id }] = await db('Tesserati?select=id', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      nome: nome.trim(), cognome: cognome.trim(), codice,
      telefono: leggiTelefono(telefono).numero,
      is_tennis_member: sport !== 'padel',
      is_padel_member: sport !== 'tennis',
      data_inizio, scadenza,
      attivo: false, is_admin: false, is_direttivo: is_direttivo === true && livello === 'Gold'
    })
  });
  try {
    await (prova ? db('prove', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ tesserato_id: id, ...prova }) })
      : aggiungiPagamento(id, true, data_inizio, scadenza, pagamento));
  } catch (e) {
    // Senza la sua riga resterebbe una tessera spenta che nessuno può accendere: si riparte da capo
    await db('Tesserati?id=eq.' + id, { method: 'DELETE' });
    throw e;
  }
  return { codice, livello };
}

// Quello che deve ancora pagare, se c'è: { nuova, scadenza }
const daPagare = id => db('pagamenti?select=nuova,scadenza&pagato_il=is.null&tesserato_id=eq.' + id).then(([p]) => p || null);

// Si rinnova chi è attivo e ha una scadenza, solo per più tempo di quanto ne ha già e se non ha un altro rinnovo da pagare
const siRinnova = async (t, scadenza) => !!t && t.attivo !== false && !!t.scadenza && scadenza > t.scadenza && !await daPagare(t.id);

// Da pagare: la tessera resta com'è fino al pagamento. telefono: solo se va aggiunto, altrimenti resta quello che c'è
async function rinnovaTesserato(id, data_inizio, scadenza, pagamento, telefono) {
  if (telefono) await db('Tesserati?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ telefono }) });
  await aggiungiPagamento(id, false, data_inizio, scadenza, pagamento);
}

// Chi ha già una tessera con questo nome, anche scritto al contrario, senza badare a maiuscole e accenti
const soloLettere = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
async function giaTesserato(nome, cognome) {
  const chi = [soloLettere(nome + ' ' + cognome), soloLettere(cognome + ' ' + nome)];
  const tutti = await db('Tesserati?select=id,nome,cognome,attivo,scadenza,telefono&order=scadenza.desc.nullsfirst');
  return tutti.find(t => chi.includes(soloLettere((t.nome || '') + ' ' + (t.cognome || '')))) || null;
}

const DOPPIONE = 'C\'è già un tesserato con questo nome. Se è un\'altra persona, la crea l\'admin da Tesserati.';

// Elenco per il direttivo: senza codici e senza dire chi non ha ancora il PIN,
// perché con quel codice si può entrare al posto suo
async function elencoTesserati() {
  const tutti = await db('Tesserati?select=id,nome,cognome,telefono,is_tennis_member,is_padel_member,data_inizio,scadenza,attivo&order=cognome,nome');
  const livelli = {}; // quasi tutti hanno le stesse date: il livello si chiede una volta sola
  return Promise.all(tutti.map(async t => {
    const date = t.data_inizio + ' ' + t.scadenza;
    livelli[date] = livelli[date] || livelloTessera(t.data_inizio, t.scadenza);
    return { ...t, livello: await livelli[date] };
  }));
}

const nomeDi = p => ((p.nome || '') + ' ' + (p.cognome || '')).replace(/\s+/g, ' ').trim();

module.exports = { APP_VECCHIA, erroreDate, erroreTessera, creaTesserato, daPagare, siRinnova, rinnovaTesserato, giaTesserato, DOPPIONE, elencoTesserati, nomeDi };
