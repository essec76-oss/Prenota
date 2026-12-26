// ============================================================
// Pagamenti delle tessere: li segnano e li vedono solo admin e direttivo
// ============================================================
// Ogni tessera nuova e ogni rinnovo ha la sua riga nella tabella pagamenti; pagato_il
// vuoto = da pagare. Chi aveva la tessera prima del 26/12/2026 non ha righe: conta come pagato.
// Una tessera nuova nasce spenta. Ad accenderla, o ad allungare quella rinnovata, è il
// database nella stessa operazione in cui si segna il pagamento (funzione applica_pagamento):
// così non resta mai «pagato» con l'accesso chiuso. Se si annulla, la tessera torna com'era.
// ============================================================

const { db } = require('./db.js');
const { avvisaAdmin } = require('./notifiche.js');
const { APP_VECCHIA, nomeDi } = require('./tessere.js');

const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });

// Admin e direttivo che riescono a entrare: possono aver preso i soldi, e occuparsi delle richieste
async function direttivoAttivo() {
  const persone = await db('Tesserati?select=id,nome,cognome,scadenza&attivo=not.is.false&or=(is_direttivo.is.true,is_admin.is.true)&order=nome,cognome');
  return persone.filter(p => !p.scadenza || p.scadenza >= oggi()).map(({ id, nome, cognome }) => ({ id, nome, cognome }));
}

// pagato_a: l'id di chi ha preso i soldi, null se è ancora da pagare. chi: la persona che lo sta scrivendo.
// Risponde { errore } oppure { pagamento }, i campi da salvare
async function leggiPagamento(pagato_a, chi) {
  if (pagato_a === undefined) return { errore: APP_VECCHIA };
  if (pagato_a === null) return { pagamento: {} };
  const persona = (await direttivoAttivo()).find(p => p.id === Number(pagato_a));
  if (!persona) return { errore: 'Scegli a chi ha pagato: deve essere una persona del direttivo.' };
  return { pagamento: { pagato_il: oggi(), pagato_a: nomeDi(persona), segnato_da: nomeDi(chi) } };
}

// In coda a «Tessera creata», «Tessera rinnovata…»
const comePagata = p => p.pagato_a ? ', pagata a ' + p.pagato_a : ', da pagare';

// Dal più recente
const elencoPagamenti = () => db('pagamenti?select=id,tesserato_id,nuova,scadenza,pagato_il,pagato_a,segnato_da,prima_scadenza&order=id.desc');

const cambiaPagamento = (filtro, campi) => db('pagamenti?select=id&' + filtro, {
  method: campi ? 'PATCH' : 'DELETE',
  headers: { Prefer: 'return=representation' },
  body: campi && JSON.stringify(campi)
}).then(righe => righe.length > 0);

// Tutte e tre rispondono false se intanto è cambiato qualcosa, per esempio perché l'ha già segnato un altro
const segnaPagato = (tesserato, pagamento) => cambiaPagamento('pagato_il=is.null&tesserato_id=eq.' + tesserato, pagamento);

const togliRinnovo = id => cambiaPagamento('nuova=is.false&pagato_il=is.null&id=eq.' + id);

async function annullaPagamento(id) {
  const [p] = await db('pagamenti?select=tesserato_id&id=eq.' + id);
  const [ultimo] = p ? await db('pagamenti?select=id&order=id.desc&limit=1&tesserato_id=eq.' + p.tesserato_id) : [];
  // Solo l'ultimo: annullandone uno vecchio la tessera tornerebbe troppo indietro
  return !!ultimo && ultimo.id === Number(id)
    && cambiaPagamento('pagato_il=not.is.null&id=eq.' + id, { pagato_il: null, pagato_a: null, segnato_da: null });
}

const avvisaPagamento = (chi, t, { pagato_a }) => avvisaAdmin('Pagamento segnato', nomeDi(chi)
  + (t.id === chi.id ? ' ha segnato il proprio pagamento: ha pagato a ' : ' ha segnato che ' + nomeDi(t) + ' ha pagato a ') + pagato_a + '.');

module.exports = { oggi, direttivoAttivo, leggiPagamento, comePagata, elencoPagamenti, segnaPagato, togliRinnovo, annullaPagamento, avvisaPagamento };
