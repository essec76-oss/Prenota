// ============================================================
// Tessere di prova: gratis, per poco tempo, una sola per persona
// ============================================================
// Ogni prova ha la sua riga nella tabella prove. È in prova chi ce l'ha e non ha ancora pagato niente
// (in_prova, nel database): dal primo pagamento è un tesserato come gli altri, con lo stesso codice.
// Ad aprire l'accesso e a spostare la scadenza è il database mentre si scrive la riga (applica_prova).
// Il direttivo dà due settimane al massimo e le allunga una volta sola, prima che la prova finisca,
// di altre due al massimo. L'admin mette il giorno che vuole, anche a prova finita.
// ============================================================

const { db } = require('./db.js');
const { avvisaAdmin } = require('./notifiche.js');
const { oggi } = require('./pagamenti.js');
const { nomeDi } = require('./tessere.js');

const GIORNI = 14;
const piuGiorni = (data, n) => new Date(Date.parse(data) + n * 864e5).toISOString().slice(0, 10);
const scritta = data => data.split('-').reverse().join('/');

// La prova di una tessera nuova. chi: la persona che la dà. Risponde { errore } oppure { prova }, i campi da salvare
function leggiProva({ scadenza }, chi, admin) {
  const massimo = piuGiorni(oggi(), GIORNI);
  if (scadenza < oggi()) return { errore: 'Questa prova sarebbe già finita: controlla la scadenza.' };
  if (!admin && scadenza > massimo) return { errore: 'Una prova può arrivare al massimo al ' + scritta(massimo) + ', due settimane da oggi. Più lunga la dà solo l\'admin.' };
  return { prova: { scadenza, data_da: nomeDi(chi) } };
}

const inProva = id => db('rpc/in_prova', { method: 'POST', body: JSON.stringify({ p_tesserato: id }) });

const elencoProve = () => db('prove?select=tesserato_id,data_il,data_da,allungata_il,allungata_da');

// t: il tesserato com'è adesso. Risponde con il motivo per cui non si può, vuoto se è fatto
async function allungaProva(t, scadenza, chi, admin) {
  const [p] = t && t.attivo !== false && t.scadenza && await inProva(t.id) ? await db('prove?select=allungata_il&tesserato_id=eq.' + t.id) : [];
  if (!p) return 'Questa prova non si può allungare: riapri l\'elenco e controlla.';
  if (!admin) {
    if (t.scadenza < oggi()) return 'La prova è già finita: adesso la può allungare solo l\'admin.';
    if (p.allungata_il) return 'Questa prova è già stata allungata: altri giorni li può dare solo l\'admin.';
    const massimo = piuGiorni(t.scadenza, GIORNI);
    if (scadenza > massimo) return 'Puoi allungarla al massimo fino al ' + scritta(massimo) + ': di più può farlo solo l\'admin.';
  }
  if (scadenza <= t.scadenza) return 'La prova arriva già al ' + scritta(t.scadenza) + ': scegli un giorno dopo.';
  if (scadenza < oggi()) return 'Scegli un giorno da oggi in poi.';

  // Il direttivo una volta sola, anche se in due la allungano insieme
  const fatta = await db('prove?select=tesserato_id&tesserato_id=eq.' + t.id + (admin ? '' : '&allungata_il=is.null'), {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ scadenza, allungata_il: oggi(), allungata_da: nomeDi(chi) })
  });
  return fatta.length ? '' : 'Intanto è cambiato qualcosa: controlla di nuovo.';
}

const avvisaProva = (chi, t, scadenza) => avvisaAdmin('Tessera di prova', nomeDi(chi) + ' ha dato una prova a ' + nomeDi(t) + ', fino al ' + scritta(scadenza) + '.');
const avvisaAllungata = (chi, t, scadenza) => avvisaAdmin('Prova allungata', nomeDi(chi) + ' ha allungato la prova di ' + nomeDi(t) + ' fino al ' + scritta(scadenza) + '.');

module.exports = { leggiProva, inProva, elencoProve, allungaProva, avvisaProva, avvisaAllungata };
