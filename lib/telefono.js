// ============================================================
// Controllo dei numeri di telefono, condiviso dagli endpoint /api
// ============================================================
// Controlla quante cifre ha e lo mette in un formato unico: «+39 333 1234567».
// Italia: cellulare 10 cifre, fisso da 9 a 11. Estero: con + o 00 davanti.
// Le stesse regole sono in js/richieste-contatto.js, per avvisare subito chi scrive.
// ============================================================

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

module.exports = { leggiTelefono };
